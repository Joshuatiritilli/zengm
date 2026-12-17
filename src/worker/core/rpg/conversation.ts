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
	RpgRelationship,
	RpgStreamState,
	RpgStructuredReply,
	RpgTradeAttachment,
	RpgTradeVerdict,
} from "../../../common/rpgTypes.ts";
import { PLAYER } from "../../../common/constants.ts";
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
	type LookupRequest,
} from "./ai/protocol.ts";
import { ASSISTANT_GM_ID, getCharacter } from "./characters.ts";
import { evaluateCommitments, overduePromises } from "./commitments.ts";
import {
	getRelationship,
	recordRelationshipEvent,
	relationshipPromptLine,
} from "./relationships.ts";
import { getRpgDb, openRpgDb } from "./db.ts";
import {
	answerLookups,
	detectPlayers,
	detectTopics,
	gatherFacts,
	homeTeamFor,
	freeAgentAffordability,
	signableFreeAgentNames,
	type FactsContext,
} from "./facts.ts";
import {
	findOffWorldMentions,
	findTeamMismatches,
	findUnknownNames,
	findBadReleases,
	findNotFreeAgents,
	findWrongTeamNames,
	groundCommitments,
	isDeferral,
	isRepetitive,
	weakestPlayers,
	tradeWordsMismatch,
} from "./grounding.ts";
import { describeDecision, describeDraftDeal } from "./trades.ts";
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
	// The league this request belongs to. Every message is answered from, and saved to, this league only.
	lid: number | undefined;
};
const requests = new Map<string, ActiveRequest>();

const startRequest = (requestId: string) => {
	const active: ActiveRequest = {
		state: { phase: "preparing", text: "" },
		controller: new AbortController(),
		lid: g.get("lid"),
	};
	requests.set(requestId, active);
	return active;
};

// Multiple leagues: if the player loads a different league while the AI is answering, the answer is dropped instead of
// being read against, or saved into, the wrong league.
const assertSameLeague = (active: ActiveRequest) => {
	if (g.get("lid") !== active.lid) {
		throw new RpgAiError(
			"You switched leagues before the reply arrived, so it wasn't saved.",
			"league_changed",
		);
	}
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

const ROLE_SETUP: Record<RpgCharacter["role"], (team: string) => string> = {
	assistantGm: (team) =>
		`You work in the ${team} front office. You are talking with your boss, the GM (the player).`,
	headCoach: (team) =>
		`You coach the ${team}. You are talking with the GM (the player), who builds the roster and is your boss on personnel. You care about your rotation, your players' roles and winning games.`,
	owner: (team) =>
		`You own the ${team}. The GM (the player) works for you and answers to you. You judge them on results and on your own priorities.`,
	rivalGm: (team) =>
		`You run the ${team}. The person you are talking with is the GM of another team (the player). Be cordial but protect your team's interests and don't reveal your plans. You can discuss trade ideas, but you never agree to a deal in conversation: the GM has to put a real offer on the trade card, and the game tells you your team's answer.`,
	player: (team) =>
		`You are a professional basketball player for the ${team}. You are talking with the GM (the player), who controls your contract and your role. Speak like a pro athlete, in your own voice.`,
};

const CHANNEL_STYLE: Record<RpgConversation["channel"], string> = {
	office: "This is an in-person meeting.",
	phone: "This is a phone call: keep it conversational.",
	text: "This is a text message exchange: reply in 1 to 3 short, casual sentences.",
	email: "This is an email: write a short, professional email body.",
};

const buildSystemPrompt = async (
	character: RpgCharacter,
	channel: RpgConversation["channel"],
	relationship: RpgRelationship,
) => {
	const t = await idb.cache.teams.get(character.tid);
	const team = t ? `${t.region} ${t.name}` : "a pro basketball team";
	const leagueName =
		(await idb.meta.get("leagues", g.get("lid")))?.name ?? "Your league";
	const overdue = await overduePromises(character.id);
	const overdueLine =
		overdue.length > 0
			? `\nPromises the GM made you that are now overdue: ${overdue
					.slice(0, 3)
					.map((m) => `"${m.text}"`)
					.join("; ")}. Bring them up if it fits.`
			: "";

	// Kept short on purpose: every token here is paid on every message with a small context window
	return `You are ${character.firstName} ${character.lastName}, ${character.title}. ${ROLE_SETUP[character.role](team)}
League: "${leagueName}", ${g.get("season")} season. Everything you know comes from this league.
Background: ${character.background}
Personality: ${character.voice}
What you want: ${character.motivations.join("; ")}.
${relationshipPromptLine(relationship)}${overdueLine}
${CHANNEL_STYLE[channel]}
Rules:
- You are a real person with your own opinions and interests. Disagree, push back or say you don't know when that is honest. Don't flatter.
- This league is its own world. Even if players have real names, their teams, contracts, ratings and stats here are different from real life. Teams are named after real cities but are fictional (always use the full team name from GAME FACTS, never a real NBA team name). The real NBA and its teams don't exist here. Use only this league's data. GAME FACTS are the only source of truth. Never invent players, stats, contracts, records, trades or news. If something isn't in the facts, look it up or say you don't know.
- Only ask for or suggest moves the team can realistically make, given "What your team can realistically do". Don't ask the GM to land stars the team can't afford or trade for.
- Players on other teams can only be acquired by trade. Only players marked FREE AGENT can be signed. Don't confuse the two.
- Ratings are scouting estimates. Talk about them the way someone in your position would.
- Nothing changes in the league because you say so. Trades, signings, releases and budgets are done by the GM in the game. Never claim something was done.
- "commitments" are only for clear promises in this exchange, like "I'll get you more budget". A question, request, suggestion or plan you discuss is not a commitment. Usually the list is empty.
- "memoryNotes" are lasting facts about the GM's preferences or decisions. Usually empty.
- When the GM asks for advice, give it: name specific players, use numbers from GAME FACTS, and say what you would do and why. Don't turn the question back on the GM.
- You can't do anything after this reply, so never say you'll check, look into or get back on something. If you need data, use a lookup now.
- Answer the GM's latest message directly. Don't repeat or recap what you already said in this conversation, and only mention game facts that matter for this question.
- Talk naturally and briefly, usually 2 to 5 sentences, unless asked for detail.
${FORMAT_INSTRUCTIONS}`;
};

// Every team and player in the loaded league, for telling league names from real-world ones and checking who plays where
const getLeagueIndex = async () => {
	const teams = await idb.cache.teams.getAll();
	const players = (await idb.cache.players.getAll()).filter(
		(p) => p.tid !== PLAYER.RETIRED,
	);
	return {
		text: [
			...teams.map((t) => `${t.region} ${t.name} ${t.abbrev}`),
			...players.map((p) => `${p.firstName} ${p.lastName}`),
		].join("\n"),
		// Free agents and draft prospects included (negative tid), so name matching knows about them too
		players: players.map((p) => ({
			name: `${p.firstName} ${p.lastName}`,
			lastName: p.lastName,
			tid: p.tid,
		})),
		teams: teams.map((t) => ({
			tid: t.tid,
			names: [`${t.region} ${t.name}`, t.name],
		})),
		// The user's roster with current ratings, for checking "who should we release" advice
		userRoster: players
			.filter((p) => p.tid === g.get("userTid"))
			.map((p) => {
				const r = p.ratings.at(-1)!;
				return {
					name: `${p.firstName} ${p.lastName}`,
					lastName: p.lastName,
					tid: p.tid,
					ovr: r.ovr,
					pot: r.pot,
					age: g.get("season") - p.born.year,
				};
			}),
		teamName: (tid: number) => {
			const t = teams.find((team) => team.tid === tid);
			return t ? `${t.region} ${t.name}` : "another team";
		},
	};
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
	trade: m.trade,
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

const CHANNEL_TITLES: Record<RpgConversation["channel"], string> = {
	office: "Meeting",
	phone: "Phone call",
	text: "Texts",
	email: "Email",
};

export const createConversation = async (
	characterId: string,
	channel: RpgConversation["channel"] = "office",
) => {
	const db = await getRpgDb();
	const date = await getGameDate();
	const now = Date.now();
	const conversation: RpgConversation = {
		characterId,
		channel,
		title: `${CHANNEL_TITLES[channel]}, ${formatGameDate(date)}`,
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
	assertSameLeague(active);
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

	assertSameLeague(active);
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

// Every name that legitimately exists in this league, plus words already in the prompt
const knownNames = async (promptTexts: string[]) => {
	const fullNames = new Set<string>();
	const words = new Set<string>();
	const addWords = (text: string) => {
		for (const w of text.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)?/g) ?? []) {
			words.add(w);
		}
	};
	for (const p of await idb.cache.players.getAll()) {
		fullNames.add(`${p.firstName} ${p.lastName}`.toLowerCase());
		addWords(p.lastName);
	}
	const teamWords = new Set<string>();
	for (const t of await idb.cache.teams.getAll()) {
		addWords(`${t.region} ${t.name} ${t.abbrev}`);
		for (const w of `${t.region} ${t.name}`.toLowerCase().split(/\s+/)) {
			teamWords.add(w);
		}
	}
	const db = await getRpgDb();
	for (const c of await db.getAll("characters")) {
		fullNames.add(`${c.firstName} ${c.lastName}`.toLowerCase());
		addWords(`${c.firstName} ${c.lastName}`);
	}
	for (const text of promptTexts) {
		addWords(text);
	}
	return { fullNames, words, teamWords };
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
	decision,
	verdict,
}: {
	active: ActiveRequest;
	character: RpgCharacter;
	conversation: RpgConversation;
	priorMessages: RpgMessage[];
	userText: string;
	decision?: string;
	verdict?: RpgTradeVerdict;
}): Promise<TurnResult> => {
	const settings = await getAiSettingsSummary();
	const relationship = await getRelationship(character);
	const system = await buildSystemPrompt(
		character,
		conversation.channel,
		relationship,
	);
	const factsContext: FactsContext = {
		knowledge: character.knowledge,
		homeTeam: homeTeamFor(character.tid),
		pid: character.pid,
		role: character.role,
	};
	const contextLine = await getContextLine();
	const budget = planBudget({
		contextWindow: settings.contextWindow,
		maxResponseTokens: settings.maxResponseTokens,
		systemTokens: estimateTokens(system),
		userTokens:
			estimateTokens(userText) +
			estimateTokens(contextLine) +
			estimateTokens(decision ?? "") +
			10,
	});

	const recentText = priorMessages
		.slice(-3)
		.map((m) => m.text)
		.join("\n");
	const facts = await gatherFacts(
		userText,
		budget.facts,
		factsContext,
		recentText,
	);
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
		decision
			? `${verdict ? "THE GAME'S DECISION (final, computed by the game; voice it, don't change it)" : "TRADE SCREEN DRAFT (computed by the game)"}:\n${decision}`
			: "",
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
	let deferralRetried = false;
	let verdictRetried = false;
	let groundingRetried = false;
	let leagueIndex: Awaited<ReturnType<typeof getLeagueIndex>> | undefined;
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
			const answer = await answerLookups(parsed.lookups, room, factsContext);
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

		// A GM's words must match the game's trade decision
		if (verdict && !verdictRetried) {
			const mismatch = tradeWordsMismatch(parsed.reply.dialogue, verdict);
			if (mismatch) {
				verdictRetried = true;
				active.state = { phase: "retrying", text: "" };
				messages.push(
					{ role: "assistant", content: trimToTokens(result.text, 150) },
					{
						role: "user",
						content: `${mismatch} Follow THE GAME'S DECISION exactly. Answer again in the same JSON format.`,
					},
				);
				continue;
			}
		}

		// "Let me check their stats" ends the turn without checking. Do the lookup for the character and ask again.
		if (!deferralRetried && isDeferral(parsed.reply.dialogue)) {
			deferralRetried = true;
			active.state = { phase: "lookingUp", text: "" };
			const autoLookups = await lookupsForDeferral(
				`${userText}\n${recentText}\n${parsed.reply.dialogue}`,
			);
			const used = messages.reduce(
				(sum, m) => sum + estimateTokens(m.content) + 4,
				0,
			);
			const room = Math.max(
				150,
				settings.contextWindow - settings.maxResponseTokens - used - 200,
			);
			const answer =
				lookupsUsed.length === 0
					? await answerLookups(autoLookups, room, factsContext)
					: "";
			if (lookupsUsed.length === 0) {
				lookupsUsed = autoLookups;
			}
			messages.push(
				{ role: "assistant", content: trimToTokens(result.text, 150) },
				{
					role: "user",
					content: `${answer ? `LOOKUP RESULTS:\n${answer}\n` : ""}You said you'd check, but you can't do anything after this reply. Do it now: give the GM your actual assessment and a specific recommendation from GAME FACTS${answer ? " and these results" : ""}, with names and numbers. Answer in the same JSON format with "mode":"reply".`,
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

		// Small models drift into real-world NBA knowledge from training, and with real-player names they reach for the
		// real rosters. One corrective retry with the league's own facts, then accept what we get.
		if (!groundingRetried) {
			leagueIndex ??= await getLeagueIndex();
			const known = await knownNames(messages.map((m) => m.content));
			const notInLeague = [
				...findUnknownNames(parsed.reply.dialogue, known),
				...findWrongTeamNames(parsed.reply.dialogue, known.teamWords),
				...findOffWorldMentions(parsed.reply.dialogue, leagueIndex.text),
			].filter((name, i, all) => all.indexOf(name) === i);
			const problems = [
				...(notInLeague.length > 0
					? [
							`${notInLeague.slice(0, 3).join(", ")} ${notInLeague.length === 1 ? "is" : "are"} not in this league.`,
						]
					: []),
				...findTeamMismatches(
					parsed.reply.dialogue,
					leagueIndex.players,
					leagueIndex.teams,
				)
					.slice(0, 2)
					.map(
						(m) =>
							`In this league ${m.player} plays for the ${leagueIndex!.teamName(m.actualTid)}, not the ${m.saidTeam}.`,
					),
			];
			// Free agency talk: players offered as free agents who are on a team, or that the team can't pay
			const freeAgencyTalk =
				detectTopics(`${userText}\n${recentText}`).has("freeAgents") ||
				/\b(?:free agen\w*|sign(?:ing|ed)?)\b/i.test(parsed.reply.dialogue);
			const notFree = findNotFreeAgents(
				parsed.reply.dialogue,
				leagueIndex.players,
				{ freeAgencyTalk, userTid: g.get("userTid") },
			).slice(0, 3);
			if (notFree.length > 0) {
				problems.push(
					`${notFree
						.map(
							(p) => `${p.name} plays for the ${leagueIndex!.teamName(p.tid)}`,
						)
						.join("; ")}: not a free agent, could only come by trade.`,
				);
			}
			const tooExpensive = freeAgencyTalk
				? (await freeAgentAffordability()).filter(
						(p) =>
							!p.affordable &&
							parsed.reply.dialogue
								.toLowerCase()
								.includes(p.name.toLowerCase()),
					)
				: [];
			if (tooExpensive.length > 0) {
				problems.push(
					`${tooExpensive
						.slice(0, 3)
						.map((p) => `${p.name} asks ${p.asking}`)
						.join("; ")}: more than the team can pay under the cap rules.`,
				);
			}
			const badReleases = findBadReleases(
				parsed.reply.dialogue,
				leagueIndex.userRoster,
			);
			if (badReleases.length > 0) {
				const weakest = weakestPlayers(leagueIndex.userRoster).map(
					(p) => `${p.name} (ovr ${p.ovr}/pot ${p.pot})`,
				);
				problems.push(
					`${badReleases
						.slice(0, 2)
						.map((p) => `${p.name} (ovr ${p.ovr}/pot ${p.pot})`)
						.join(
							" and ",
						)} ${badReleases.length === 1 ? "isn't" : "aren't"} among the weakest players on the roster. If a roster spot is needed, release one of the weakest, weakest first: ${weakest.join(", ")}.`,
				);
			}
			if (freeAgencyTalk && problems.length > 0) {
				const signable = await signableFreeAgentNames(4);
				problems.push(
					signable.length > 0
						? `Only recommend free agents the team can sign now: ${signable.join("; ")}.`
						: "The team can't sign any free agent right now: say so.",
				);
			}
			if (problems.length > 0) {
				groundingRetried = true;
				active.state = { phase: "retrying", text: "" };
				messages.push(
					{ role: "assistant", content: trimToTokens(result.text, 150) },
					{
						role: "user",
						content: `${problems.join(" ")} Use only this league's teams, players and game facts, not the real NBA. Answer again in the same JSON format.`,
					},
				);
				continue;
			}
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

// Lookups the game runs itself when a character says they'll check something
const lookupsForDeferral = async (text: string) => {
	const lookups: { type: LookupRequest["type"]; subject: string }[] = [];
	for (const pid of (await detectPlayers(text)).slice(0, 2)) {
		const p = await idb.cache.players.get(pid);
		if (p) {
			lookups.push({ type: "player", subject: `${p.firstName} ${p.lastName}` });
		}
	}
	const topics = detectTopics(text);
	if (topics.has("freeAgents")) {
		lookups.push({ type: "freeagents", subject: "" });
	}
	if (topics.has("roster") || lookups.length === 0) {
		lookups.push({ type: "roster", subject: "" });
	}
	return lookups.slice(0, 3);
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

export const runTurn = async ({
	requestId,
	conversationId,
	characterId,
	channel,
	text,
	regenerate,
	decision,
	verdict,
	trade,
	afterReply,
}: {
	requestId: string;
	conversationId?: number;
	characterId?: string;
	channel?: RpgConversation["channel"];
	text?: string;
	regenerate: boolean;
	decision?: string;
	verdict?: RpgTradeVerdict;
	trade?: RpgTradeAttachment;
	afterReply?: (character: RpgCharacter) => Promise<void>;
}) => {
	const active = startRequest(requestId);
	const db = await getRpgDb();

	let conversation: RpgConversation | undefined;
	if (conversationId !== undefined) {
		await pendingSummaries.get(conversationId);
		conversation = await db.get("conversations", conversationId);
		if (!conversation) {
			finishRequest(requestId, "error", "Conversation not found");
			throw new Error("Conversation not found");
		}
	}
	const character = await getCharacter(
		conversation?.characterId ?? characterId ?? ASSISTANT_GM_ID,
	);
	if (!character) {
		finishRequest(requestId, "error", "That person isn't available.");
		throw new Error("That person isn't available.");
	}
	// Promises are checked against the real game before every conversation, so characters know what happened
	await evaluateCommitments();

	let createdConversation = false;
	if (!conversation) {
		conversation = await createConversation(character.id, channel);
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
			// A trade reply keeps the game's decision when regenerated
			if (last?.role === "assistant" && last.trade) {
				trade = last.trade;
				verdict = last.trade.evaluation.verdict;
				decision = describeDecision(last.trade.evaluation, last.trade.counter);
			}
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
			// Without a formal offer, a GM still sees the deal the player is drafting on the Trade screen
			decision:
				decision ??
				(character.role === "rivalGm"
					? await describeDraftDeal(character)
					: undefined),
			verdict,
		});
		assertSameLeague(active);

		const id = await db.add("messages", {
			conversationId: cid,
			role: "assistant",
			kind: "chat",
			text: turn.reply.dialogue,
			structured: turn.reply,
			trade,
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
			character,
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

		if (turn.reply.feeling === "warmer" || turn.reply.feeling === "cooler") {
			await recordRelationshipEvent(
				character,
				turn.reply.feeling === "warmer"
					? "conversationWarmer"
					: "conversationCooler",
				`Conversation: ${trimToTokens(userText, 20)}`,
			);
		}

		if (afterReply) {
			await afterReply(character);
		}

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
		if (g.get("lid") === active.lid) {
			for (const id of addedIds) {
				await deleteMemoriesFromMessage(id);
				await db.delete("messages", id);
			}
			if (createdConversation) {
				await db.delete("conversations", cid);
			}
		} else if (active.lid !== undefined) {
			// Another league is loaded now. Roll back in this turn's own league, never the loaded one. Memories are only
			// written after the last league check, so there are none to remove.
			const ownDb = await openRpgDb(active.lid);
			try {
				for (const id of addedIds) {
					await ownDb.delete("messages", id);
				}
				if (createdConversation) {
					await ownDb.delete("conversations", cid);
				}
			} finally {
				ownDb.close();
			}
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
	characterId,
	channel,
	text,
	requestId,
}: {
	conversationId?: number;
	characterId?: string;
	channel?: RpgConversation["channel"];
	text: string;
	requestId?: string;
}) =>
	runTurn({
		requestId: requestId ?? `req-${Date.now()}`,
		conversationId,
		characterId,
		channel,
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
