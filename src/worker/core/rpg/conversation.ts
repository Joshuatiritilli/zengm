// Franchise RPG: conversation engine. Built to work well with a small local model (qwen3:8b with a 4096-token
// context by default) and with any other provider.
//
// Flow for one player message:
// 1. The game gathers the facts the message is about (roster, player, standings...) and the character's relevant
//    memories, and fits them, a summary of older conversation, and the most recent messages into the context budget.
// 2. The model answers in a provider-neutral JSON protocol (ai/protocol.ts). If it needs more information it may ask
//    for one round of lookups, which game code validates and answers.
// 3. Invalid output gets a short corrective retry (up to the configured limit). Nothing is saved until a valid reply
//    exists, so malformed output can never corrupt the save.
// 4. The reply, its proposals, commitments and memory notes are stored in the RPG database. If anything fails or the
//    player cancels, this turn's records are rolled back.

import type {
	RpgCharacter,
	RpgChatDisplayMessage,
	RpgConversation,
	RpgMessage,
	RpgStreamState,
	RpgStructuredReply,
} from "../../../common/rpgTypes.ts";
import { g } from "../../util/index.ts";
import { idb } from "../../db/index.ts";
import {
	generate,
	getAiSettingsSummary,
	RpgAiError,
	type AiMessage,
	type AiTask,
	type GenerateResult,
} from "./ai/aiClient.ts";
import {
	estimateTokens,
	fitRecentMessages,
	planBudget,
	trimToTokens,
} from "./ai/context.ts";
import {
	extractPartialDialogue,
	FORMAT_INSTRUCTIONS,
	parseResponse,
	ProtocolError,
	RESPONSE_SCHEMA,
} from "./ai/protocol.ts";
import { getOrCreateAssistantGm } from "./characters.ts";
import { getRpgDb } from "./db.ts";
import { answerLookups, gatherFacts } from "./facts.ts";
import { groundCommitments, isRepetitive } from "./grounding.ts";
import { formatGameDate, getGameDate } from "./gameStateApi.ts";
import {
	deleteMemoriesFromMessage,
	retrieveMemories,
	saveMemoriesFromReply,
} from "./memory.ts";

// ---------------------------------------------------------------------------------------------------------------
// Live request state, polled by the UI for streaming text and progress, and used to cancel.

type ActiveRequest = {
	state: RpgStreamState;
	controller: AbortController;
};
const requests = new Map<string, ActiveRequest>();

const startRequest = (requestId: string) => {
	const active: ActiveRequest = {
		state: { phase: "preparing", text: "" },
		controller: new AbortController(),
	};
	requests.set(requestId, active);
	return active;
};

const finishRequest = (
	requestId: string,
	phase: "done" | "error" | "cancelled",
	error?: string,
) => {
	const active = requests.get(requestId);
	if (active) {
		active.state = { ...active.state, phase, error };
		// Keep the final state briefly so the UI's last poll sees it
		setTimeout(() => requests.delete(requestId), 30_000);
	}
};

export const getStreamState = (requestId: string): RpgStreamState => {
	return requests.get(requestId)?.state ?? { phase: "waiting", text: "" };
};

export const cancelRequest = (requestId: string) => {
	const active = requests.get(requestId);
	if (active && !["done", "error", "cancelled"].includes(active.state.phase)) {
		active.controller.abort();
		return true;
	}
	return false;
};

// Background summaries run after a reply is shown. The next turn in the same conversation waits for them.
const pendingSummaries = new Map<number, Promise<void>>();

// ---------------------------------------------------------------------------------------------------------------
// Prompt pieces

const buildSystemPrompt = async (character: RpgCharacter) => {
	const t = await idb.cache.teams.get(character.tid);
	const teamName = t ? `${t.region} ${t.name}` : "the team";

	// Kept short on purpose: every token here is paid on every message with a small context window
	return `You are ${character.firstName} ${character.lastName}, ${character.title} of the ${teamName}, a pro basketball team. You are talking with your boss, the GM (the player).
Background: ${character.background}
Personality: ${character.voice}
Rules:
- You are a real person with your own opinions. Disagree, push back or say you don't know when that is honest. Don't flatter.
- GAME FACTS are the only source of truth. Never invent players, stats, contracts, records, trades or news. If something isn't in the facts, look it up or say you don't know.
- Ratings are scouting estimates. Talk about them like a front office would.
- You can't make moves yourself. The GM executes trades, signings and releases. Never claim something was done.
- "commitments" are only for clear promises in this exchange, like "I'll get you more budget". A question, request, suggestion or plan you discuss is not a commitment. Usually the list is empty.
- "memoryNotes" are lasting facts about the GM's preferences or decisions. Usually empty.
- Answer the GM's latest message directly. Don't repeat or recap what you already said in this conversation, and only mention game facts that matter for this question.
- Talk naturally and briefly, usually 2 to 5 sentences, unless asked for detail.
${FORMAT_INSTRUCTIONS}`;
};

const getContextLine = async () => {
	const date = await getGameDate();
	const ts = await idb.cache.teamSeasons.indexGet("teamSeasonsBySeasonTid", [
		g.get("season"),
		g.get("userTid"),
	]);
	const record = ts ? `, record ${ts.won}-${ts.lost}` : "";
	return `[${formatGameDate(date)}${record}]`;
};

// How earlier assistant turns appear in the prompt: the same JSON shape the model is asked to produce, but only the
// dialogue, so it stays cheap and the model keeps answering in JSON
const assistantHistoryText = (m: RpgMessage) =>
	JSON.stringify({ mode: "reply", dialogue: m.text });

const toDisplay = (m: RpgMessage): RpgChatDisplayMessage => ({
	id: m.id!,
	role: m.role,
	text: m.text,
	structured: m.structured,
	toolCalls: m.toolCalls,
	meta: m.meta,
	gameDate: m.gameDate,
	createdAtMs: m.createdAtMs,
});

// ---------------------------------------------------------------------------------------------------------------
// Conversation storage

export const listConversations = async () => {
	const db = await getRpgDb();
	const conversations = await db.getAll("conversations");
	return conversations.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
};

export const getConversationMessages = async (conversationId: number) => {
	const db = await getRpgDb();
	const messages = await db.getAllFromIndex(
		"messages",
		"conversationId",
		conversationId,
	);
	messages.sort((a, b) => a.id! - b.id!);
	return messages;
};

const getChatMessages = async (conversationId: number) =>
	(await getConversationMessages(conversationId)).filter(
		(m) => m.kind === "chat",
	);

export const getConversationDisplay = async (conversationId: number) =>
	(await getChatMessages(conversationId)).map(toDisplay);

export const createConversation = async (characterId: string) => {
	const db = await getRpgDb();
	const date = await getGameDate();
	const now = Date.now();
	const conversation: RpgConversation = {
		characterId,
		channel: "office",
		title: `Office meeting, ${formatGameDate(date)}`,
		createdAt: date,
		updatedAt: date,
		createdAtMs: now,
		updatedAtMs: now,
	};
	const id = await db.add("conversations", conversation);
	return { ...conversation, id };
};

// ---------------------------------------------------------------------------------------------------------------
// One model call, with usage recording and streaming into the request state

const callModel = async ({
	active,
	conversationId,
	task,
	messages,
	maxTokens,
	schema,
	streamDialogue,
}: {
	active: ActiveRequest;
	conversationId: number;
	task: AiTask;
	messages: AiMessage[];
	maxTokens?: number;
	schema?: Record<string, unknown>;
	streamDialogue: boolean;
}): Promise<GenerateResult> => {
	const promptTokens = messages.reduce(
		(sum, m) => sum + estimateTokens(m.content) + 4,
		0,
	);
	const result = await generate({
		task,
		messages,
		schema,
		maxTokens,
		signal: active.controller.signal,
		onQueued: (queued) => {
			if (queued) {
				active.state = { ...active.state, phase: "queued" };
			} else if (active.state.phase === "queued") {
				active.state = { ...active.state, phase: "preparing" };
			}
		},
		onDelta: streamDialogue
			? (fullText) => {
					const dialogue = extractPartialDialogue(fullText);
					if (dialogue !== "") {
						active.state = { phase: "writing", text: dialogue };
					}
				}
			: undefined,
	});

	const db = await getRpgDb();
	await db.add("usage", {
		conversationId,
		task,
		provider: result.provider,
		model: result.model,
		inputTokens: result.inputTokens ?? promptTokens,
		outputTokens: result.outputTokens ?? estimateTokens(result.text),
		estimated: result.inputTokens === undefined,
		ms: result.ms,
		createdAtMs: Date.now(),
	});
	return result;
};

// ---------------------------------------------------------------------------------------------------------------
// The turn itself

type TurnResult = {
	reply: RpgStructuredReply;
	result: GenerateResult;
	attempts: number;
	lookups: { type: string; subject: string }[];
	promptTokens: number;
};

const runModelTurn = async ({
	active,
	character,
	conversation,
	priorMessages,
	userText,
}: {
	active: ActiveRequest;
	character: RpgCharacter;
	conversation: RpgConversation;
	priorMessages: RpgMessage[];
	userText: string;
}): Promise<TurnResult> => {
	const settings = await getAiSettingsSummary();
	const system = await buildSystemPrompt(character);
	const contextLine = await getContextLine();
	const budget = planBudget({
		contextWindow: settings.contextWindow,
		maxResponseTokens: settings.maxResponseTokens,
		systemTokens: estimateTokens(system),
		userTokens: estimateTokens(userText) + estimateTokens(contextLine) + 10,
	});

	const facts = await gatherFacts(userText, budget.facts);
	const memories = await retrieveMemories(
		character.id,
		userText,
		budget.memories,
	);
	const summary = conversation.summary
		? trimToTokens(conversation.summary, budget.summary)
		: "";

	// Unused budget from facts, memories and summary goes to history
	const historyBudget =
		budget.history +
		(budget.facts - estimateTokens(facts)) +
		(budget.memories - estimateTokens(memories.text)) +
		(budget.summary - estimateTokens(summary));
	const unsummarized = priorMessages.filter(
		(m) =>
			conversation.summarizedThroughMessageId === undefined ||
			m.id! > conversation.summarizedThroughMessageId,
	);
	const recent = fitRecentMessages(
		unsummarized.map((m) => ({
			m,
			text: m.role === "assistant" ? assistantHistoryText(m) : m.text,
		})),
		Math.max(0, historyBudget),
	);

	const systemContent = summary
		? `${system}\nEARLIER IN THIS CONVERSATION (summary):\n${summary}`
		: system;
	const finalUser = [
		facts ? `GAME FACTS:\n${facts}` : "",
		memories.text ? `WHAT YOU REMEMBER:\n${memories.text}` : "",
		`${contextLine} GM: ${userText}`,
	]
		.filter(Boolean)
		.join("\n\n");

	// Facts go in the last message, after the history, so the start of the prompt stays the same between messages.
	// Local servers reuse their cache for an unchanged prefix, which makes replies start faster.
	const messages: AiMessage[] = [
		{ role: "system", content: systemContent },
		...recent.messages.map(({ m, text }) => ({
			role: m.role,
			content: text,
		})),
		{ role: "user", content: finalUser },
	];
	const promptTokens = messages.reduce(
		(sum, m) => sum + estimateTokens(m.content) + 4,
		0,
	);

	let lookupsUsed: { type: string; subject: string }[] = [];
	let attempts = 0;
	let retriesLeft = settings.maxRetries;
	let repetitionRetried = false;
	const previousReplies = unsummarized
		.filter((m) => m.role === "assistant")
		.slice(-6)
		.map((m) => m.text);

	while (true) {
		attempts += 1;
		const allowLookup = lookupsUsed.length === 0;
		const result = await callModel({
			active,
			conversationId: conversation.id!,
			task: "dialogue",
			messages,
			schema: RESPONSE_SCHEMA as unknown as Record<string, unknown>,
			streamDialogue: true,
		});

		let parsed;
		try {
			parsed = parseResponse(result.text, { allowLookup });
		} catch (error) {
			if (!(error instanceof ProtocolError) || retriesLeft <= 0) {
				throw new RpgAiError(
					"The AI's reply couldn't be understood, even after retrying. Try again, or try a larger model in AI Settings.",
					"invalid_output",
				);
			}
			retriesLeft -= 1;
			active.state = { phase: "retrying", text: "" };
			messages.push(
				{ role: "assistant", content: trimToTokens(result.text, 150) },
				{
					role: "user",
					content: `That response was invalid: ${error.message} Respond again with only the JSON object.`,
				},
			);
			continue;
		}

		if (parsed.mode === "lookup") {
			active.state = { phase: "lookingUp", text: "" };
			lookupsUsed = parsed.lookups;
			// The lookup answer must fit in what's left of the window
			const used = messages.reduce(
				(sum, m) => sum + estimateTokens(m.content) + 4,
				0,
			);
			const room = Math.max(
				150,
				settings.contextWindow - settings.maxResponseTokens - used - 150,
			);
			const answer = await answerLookups(parsed.lookups, room);
			messages.push(
				{
					role: "assistant",
					content: JSON.stringify({ mode: "lookup", lookups: parsed.lookups }),
				},
				{
					role: "user",
					content: `LOOKUP RESULTS:\n${answer || "Nothing found."}\nNow answer the GM with "mode":"reply". No more lookups.`,
				},
			);
			continue;
		}

		// Small models often restate what they already said. One corrective retry, then accept what we get.
		const repetition = isRepetitive(parsed.reply.dialogue, previousReplies);
		if (repetition.repetitive && !repetitionRetried) {
			repetitionRetried = true;
			active.state = { phase: "retrying", text: "" };
			messages.push(
				{ role: "assistant", content: trimToTokens(result.text, 150) },
				{
					role: "user",
					content: `You are repeating what you already told the GM ("${trimToTokens(repetition.repeated[0] ?? "", 40)}"). Answer the GM's latest message directly with new information or a new angle, in the same JSON format.`,
				},
			);
			continue;
		}

		// Promises are checked against the actual words, not taken from the model on faith
		const reply = {
			...parsed.reply,
			commitments: groundCommitments({
				reply: parsed.reply,
				playerText: userText,
			}),
		};

		return {
			reply,
			result,
			attempts,
			lookups: lookupsUsed,
			promptTokens,
		};
	}
};

// After a reply, fold older messages into the running summary if the history no longer fits comfortably
const maybeSummarize = async (conversationId: number) => {
	const db = await getRpgDb();
	const conversation = await db.get("conversations", conversationId);
	if (!conversation) {
		return;
	}
	const settings = await getAiSettingsSummary();
	const chat = await getChatMessages(conversationId);
	const unsummarized = chat.filter(
		(m) =>
			conversation.summarizedThroughMessageId === undefined ||
			m.id! > conversation.summarizedThroughMessageId,
	);
	const historyTokens = unsummarized.reduce(
		(sum, m) => sum + estimateTokens(m.text) + 4,
		0,
	);
	// Roughly a third of the window for raw history before summarizing
	const threshold = Math.round(settings.contextWindow * 0.33);
	if (historyTokens <= threshold || unsummarized.length < 6) {
		return;
	}

	// Summarize all but the last 4 messages
	const toFold = unsummarized.slice(0, -4);
	const transcript = trimToTokens(
		toFold
			.map((m) => `${m.role === "user" ? "GM" : "You"}: ${m.text}`)
			.join("\n"),
		Math.round(settings.contextWindow * 0.5),
	);
	const summaryRequestId = `summary-${conversationId}-${Date.now()}`;
	const active = startRequest(summaryRequestId);
	try {
		const result = await callModel({
			active,
			conversationId,
			task: "summary",
			maxTokens: 250,
			streamDialogue: false,
			messages: [
				{
					role: "system",
					content:
						"You keep concise notes of a basketball front office conversation. Write plain text, at most 120 words. Keep decisions, opinions, names, numbers and promises. No JSON.",
				},
				{
					role: "user",
					content: `${conversation.summary ? `Notes so far:\n${conversation.summary}\n\n` : ""}New conversation to add:\n${transcript}\n\nWrite the updated notes.`,
				},
			],
		});
		const text = result.text
			.replace(/<think>[\S\s]*?<\/think>/gi, "")
			.trim()
			.slice(0, 1500);
		if (text !== "") {
			const latest = await db.get("conversations", conversationId);
			if (latest) {
				await db.put("conversations", {
					...latest,
					summary: text,
					summarizedThroughMessageId: toFold.at(-1)!.id,
				});
			}
		}
	} finally {
		requests.delete(summaryRequestId);
	}
};

const runTurn = async ({
	requestId,
	conversationId,
	text,
	regenerate,
}: {
	requestId: string;
	conversationId?: number;
	text?: string;
	regenerate: boolean;
}) => {
	const active = startRequest(requestId);
	const character = await getOrCreateAssistantGm();
	const db = await getRpgDb();

	let conversation: RpgConversation | undefined;
	let createdConversation = false;
	if (conversationId !== undefined) {
		await pendingSummaries.get(conversationId);
		conversation = await db.get("conversations", conversationId);
		if (!conversation) {
			finishRequest(requestId, "error", "Conversation not found");
			throw new Error("Conversation not found");
		}
	} else {
		conversation = await createConversation(character.id);
		createdConversation = true;
	}
	const cid = conversation.id!;
	const gameDate = await getGameDate();
	const addedIds: number[] = [];

	try {
		let chat = await getChatMessages(cid);
		let userText: string;

		if (regenerate) {
			// Drop the last reply (and the memories it created), then answer the same player message again
			const last = chat.at(-1);
			const lastUser = last?.role === "assistant" ? chat.at(-2) : last;
			if (!lastUser || lastUser.role !== "user") {
				throw new Error("There is no message to regenerate a reply for.");
			}
			if (last?.role === "assistant") {
				await deleteMemoriesFromMessage(last.id!);
				await db.delete("messages", last.id!);
			}
			userText = lastUser.text;
			chat = chat.filter((m) => m.id! < lastUser.id!);
		} else {
			userText = (text ?? "").trim();
			if (userText === "") {
				throw new Error("Message is empty");
			}
			if (userText.length > 4000) {
				throw new Error("Message is too long (4,000 characters max)");
			}
			addedIds.push(
				await db.add("messages", {
					conversationId: cid,
					role: "user",
					kind: "chat",
					text: userText,
					gameDate,
					createdAtMs: Date.now(),
				}),
			);
		}

		const turn = await runModelTurn({
			active,
			character,
			conversation,
			priorMessages: chat,
			userText,
		});

		const id = await db.add("messages", {
			conversationId: cid,
			role: "assistant",
			kind: "chat",
			text: turn.reply.dialogue,
			structured: turn.reply,
			toolCalls: turn.lookups.map((l) => ({
				name: `lookup_${l.type}`,
				input: { subject: l.subject },
				ok: true,
			})),
			meta: {
				provider: turn.result.provider,
				model: turn.result.model,
				ms: turn.result.ms,
				promptTokens: turn.result.inputTokens ?? turn.promptTokens,
				attempts: turn.attempts,
			},
			gameDate,
			createdAtMs: Date.now(),
		});
		addedIds.push(id);

		await saveMemoriesFromReply({
			characterId: character.id,
			reply: turn.reply,
			gameDate,
			conversationId: cid,
			sourceMessageId: id,
		});

		await db.put("conversations", {
			...(await db.get("conversations", cid))!,
			updatedAt: gameDate,
			updatedAtMs: Date.now(),
		});

		const saved = await db.get("messages", id);
		active.state = { phase: "done", text: turn.reply.dialogue };
		finishRequest(requestId, "done");

		const summaryPromise = maybeSummarize(cid)
			.catch((error) => {
				console.warn("Franchise RPG: conversation summary failed", error);
			})
			.finally(() => {
				pendingSummaries.delete(cid);
			});
		pendingSummaries.set(cid, summaryPromise);

		return { conversationId: cid, reply: toDisplay(saved!) };
	} catch (error) {
		// Roll back this turn so the stored history stays complete and valid
		for (const id of addedIds) {
			await deleteMemoriesFromMessage(id);
			await db.delete("messages", id);
		}
		if (createdConversation) {
			await db.delete("conversations", cid);
		}
		const cancelled = active.controller.signal.aborted;
		finishRequest(
			requestId,
			cancelled ? "cancelled" : "error",
			error instanceof Error ? error.message : String(error),
		);
		if (cancelled) {
			throw new RpgAiError("Cancelled.", "cancelled");
		}
		throw error;
	}
};

export const sendMessageToCharacter = ({
	conversationId,
	text,
	requestId,
}: {
	conversationId?: number;
	text: string;
	requestId?: string;
}) =>
	runTurn({
		requestId: requestId ?? `req-${Date.now()}`,
		conversationId,
		text,
		regenerate: false,
	});

export const regenerateLastReply = ({
	conversationId,
	requestId,
}: {
	conversationId: number;
	requestId?: string;
}) =>
	runTurn({
		requestId: requestId ?? `req-${Date.now()}`,
		conversationId,
		regenerate: true,
	});

export const getUsageSummary = async () => {
	const db = await getRpgDb();
	const records = await db.getAll("usage");
	let inputTokens = 0;
	let outputTokens = 0;
	let totalMs = 0;
	let timed = 0;
	let estimated = false;
	for (const r of records) {
		inputTokens += r.inputTokens;
		outputTokens += r.outputTokens;
		if (r.ms !== undefined) {
			totalMs += r.ms;
			timed += 1;
		}
		if (r.estimated) {
			estimated = true;
		}
	}
	return {
		requests: records.length,
		inputTokens,
		outputTokens,
		avgMs: timed > 0 ? Math.round(totalMs / timed) : 0,
		estimated,
	};
};
