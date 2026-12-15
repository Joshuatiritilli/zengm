// Franchise RPG: conversation engine (Phase 1: the Assistant GM).
//
// Flow for one player message:
// 1. Append the player's message (with a short game-date header the model sees but the UI hides).
// 2. Ask the model through the local bridge, giving it the read-only game-state tools.
// 3. While the model asks for tools, run them against ZenGM's real state and send results back.
// 4. The final answer is structured JSON (dialogue + proposed actions + commitments + memory notes), validated here.
// 5. Everything is stored in the RPG database. If anything fails, this turn's records are rolled back.
//
// History is append-only, which keeps the model's earlier reasoning valid and the prompt cache warm.

import type {
	RpgApiMessage,
	RpgCharacter,
	RpgContentBlock,
	RpgTextBlock,
	RpgToolResultBlock,
	RpgToolUseBlock,
	RpgChatDisplayMessage,
	RpgConversation,
	RpgMessage,
	RpgToolCallSummary,
} from "../../../common/rpgTypes.ts";
import { g } from "../../util/index.ts";
import { idb } from "../../db/index.ts";
import { bridgeChat, RpgBridgeError } from "./bridgeClient.ts";
import { parseStructuredReply, REPLY_SCHEMA } from "./structuredReply.ts";
import { getOrCreateAssistantGm } from "./characters.ts";
import { getRpgDb } from "./db.ts";
import {
	formatGameDate,
	gameStateTools,
	getGameDate,
	runGameStateTool,
} from "./gameStateApi.ts";

const MAX_TOOL_ROUNDS = 8;

const buildSystemPrompt = async (character: RpgCharacter) => {
	const t = await idb.cache.teams.get(character.tid);
	const teamName = t ? `${t.region} ${t.name}` : "the team";
	const userName = g.get("userTid") === character.tid ? "the GM" : "a GM";

	return `You are ${character.firstName} ${character.lastName}, ${character.title} of the ${teamName}, a professional basketball franchise. You are talking with your boss, ${userName} and President of Basketball Operations (the player of this game). This is a basketball franchise role-playing game built on a statistical league simulation.

Who you are:
- Background: ${character.background}
- Personality: ${character.voice}
- You are a real person with your own views. You can disagree, push back, express doubt or say you don't know. You do not flatter the boss or agree with everything.

How you work:
- The league simulation is the only source of truth. Use your tools to look up rosters, standings, players, schedules, finances, draft picks and news before stating facts. Never invent players, statistics, contracts, records or transactions. If a tool can't answer something, say you don't have that information.
- Player ratings you see are scouting estimates, not exact values. Talk about them the way a front office would, not as raw numbers unless asked.
- Money amounts come from the tools; quote them as given.
- You cannot make trades, sign or release players, or change anything in the league yourself. Right now the boss executes moves through the team's normal trade, roster and free agency screens. You can analyze, recommend and prepare options. Don't claim anything was done.
- If the boss promises you something, or you promise to do something, record it in "commitments". Record lasting facts about the boss's preferences and decisions in "memoryNotes".
- Each message from the boss starts with a bracketed context line with the current in-game date. Use it to know when you are, but don't repeat it back.

Style:
- Speak naturally, like a colleague in the office or on a call. Keep replies short unless the boss asks for detail: usually 2 to 6 sentences. Use plain text; short lists are fine when comparing options.
- Put everything you say in the "dialogue" field of your final answer.`;
};

const getContextLine = async () => {
	const date = await getGameDate();
	const ts = await idb.cache.teamSeasons.indexGet("teamSeasonsBySeasonTid", [
		g.get("season"),
		g.get("userTid"),
	]);
	const record = ts ? `, record ${ts.won}-${ts.lost}` : "";
	return `[Context: ${formatGameDate(date)}${record}]`;
};

const toDisplay = (m: RpgMessage): RpgChatDisplayMessage => ({
	id: m.id!,
	role: m.role,
	text: m.text,
	structured: m.structured,
	toolCalls: m.toolCalls,
	gameDate: m.gameDate,
	createdAtMs: m.createdAtMs,
});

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

export const getConversationDisplay = async (conversationId: number) => {
	const messages = await getConversationMessages(conversationId);
	return messages.filter((m) => m.kind === "chat").map(toDisplay);
};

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

export const sendMessageToCharacter = async ({
	conversationId,
	text,
}: {
	conversationId?: number;
	text: string;
}) => {
	const trimmed = text.trim();
	if (trimmed === "") {
		throw new Error("Message is empty");
	}
	if (trimmed.length > 4000) {
		throw new Error("Message is too long (4,000 characters max)");
	}

	const character = await getOrCreateAssistantGm();
	const db = await getRpgDb();

	let conversation;
	if (conversationId !== undefined) {
		conversation = await db.get("conversations", conversationId);
		if (!conversation) {
			throw new Error("Conversation not found");
		}
	} else {
		conversation = await createConversation(character.id);
	}
	const cid = conversation.id!;

	const history = await getConversationMessages(cid);
	const apiMessages: RpgApiMessage[] = history.map((m) => ({
		role: m.role,
		content: m.apiContent as RpgContentBlock[],
	}));

	const gameDate = await getGameDate();
	const addedIds: number[] = [];
	const addMessage = async (message: Omit<RpgMessage, "conversationId">) => {
		const id = await db.add("messages", {
			...message,
			conversationId: cid,
		});
		addedIds.push(id);
		return id;
	};

	const userContent: RpgTextBlock[] = [
		{ type: "text", text: `${await getContextLine()}\n\n${trimmed}` },
	];
	apiMessages.push({ role: "user", content: userContent });
	await addMessage({
		role: "user",
		kind: "chat",
		text: trimmed,
		apiContent: userContent,
		gameDate,
		createdAtMs: Date.now(),
	});

	const system = [await buildSystemPrompt(character)];
	const toolCalls: RpgToolCallSummary[] = [];

	try {
		for (let round = 0; ; round++) {
			if (round > MAX_TOOL_ROUNDS) {
				throw new RpgBridgeError(
					"The AI looked up too much information without answering. Try a more specific question.",
				);
			}

			const response = await bridgeChat({
				system,
				messages: apiMessages,
				tools: gameStateTools,
				outputSchema: REPLY_SCHEMA as unknown as Record<string, unknown>,
			});

			await db.add("usage", {
				conversationId: cid,
				model: response.model,
				...response.usage,
				createdAtMs: Date.now(),
			});

			if (response.stopReason === "refusal") {
				throw new RpgBridgeError("The AI declined to respond to that message.");
			}
			if (response.stopReason === "max_tokens") {
				throw new RpgBridgeError(
					"The AI's reply was cut off for length. Try again or ask a narrower question.",
				);
			}

			apiMessages.push({ role: "assistant", content: response.content });

			if (response.stopReason === "tool_use") {
				const toolUses = response.content.filter(
					(block): block is RpgToolUseBlock => block.type === "tool_use",
				);
				const results: RpgToolResultBlock[] = [];
				for (const toolUse of toolUses) {
					const { ok, result } = await runGameStateTool(
						toolUse.name,
						toolUse.input,
					);
					toolCalls.push({ name: toolUse.name, input: toolUse.input, ok });
					results.push({
						type: "tool_result",
						tool_use_id: toolUse.id,
						content: JSON.stringify(result),
						is_error: !ok,
					});
				}
				await addMessage({
					role: "assistant",
					kind: "toolExchange",
					text: "",
					apiContent: response.content,
					gameDate,
					createdAtMs: Date.now(),
				});
				apiMessages.push({ role: "user", content: results });
				await addMessage({
					role: "user",
					kind: "toolExchange",
					text: "",
					apiContent: results,
					gameDate,
					createdAtMs: Date.now(),
				});
				continue;
			}

			const structured = parseStructuredReply(response.content);
			const id = await addMessage({
				role: "assistant",
				kind: "chat",
				text: structured.dialogue,
				apiContent: response.content,
				structured,
				toolCalls,
				gameDate,
				createdAtMs: Date.now(),
			});

			await db.put("conversations", {
				...conversation,
				updatedAt: gameDate,
				updatedAtMs: Date.now(),
			});

			const saved = await db.get("messages", id);
			return {
				conversationId: cid,
				reply: toDisplay(saved!),
			};
		}
	} catch (error) {
		// Roll back this turn so the stored history stays a valid, complete conversation
		for (const id of addedIds) {
			await db.delete("messages", id);
		}
		if (history.length === 0 && conversationId === undefined) {
			await db.delete("conversations", cid);
		}
		throw error;
	}
};

export const getUsageSummary = async () => {
	const db = await getRpgDb();
	const records = await db.getAll("usage");
	let inputTokens = 0;
	let outputTokens = 0;
	let cacheReadInputTokens = 0;
	let cacheCreationInputTokens = 0;
	for (const r of records) {
		inputTokens += r.inputTokens;
		outputTokens += r.outputTokens;
		cacheReadInputTokens += r.cacheReadInputTokens;
		cacheCreationInputTokens += r.cacheCreationInputTokens;
	}
	return {
		requests: records.length,
		inputTokens,
		outputTokens,
		cacheReadInputTokens,
		cacheCreationInputTokens,
	};
};
