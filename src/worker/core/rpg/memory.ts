// Franchise RPG: long-term character memory. Memories live in the game database, one set per character, so the
// shared language model only ever sees the memories of the character it is currently playing.

import type {
	RpgGameDate,
	RpgMemory,
	RpgStructuredReply,
} from "../../../common/rpgTypes.ts";
import { estimateTokens } from "./ai/context.ts";
import { getRpgDb } from "./db.ts";
import { formatGameDate } from "./gameStateApi.ts";

const STOP_WORDS = new Set(
	"about above after again against also been before being below between both could does doing down during each from further have having here into itself just more most other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your yours you'll we're it's i'm".split(
		" ",
	),
);

export const keywords = (text: string) =>
	new Set(
		text
			.toLowerCase()
			.replace(/[^\d 'a-z]+/g, " ")
			.split(/\s+/)
			.filter((w) => w.length >= 4 && !STOP_WORDS.has(w)),
	);

const similarity = (a: string, b: string) => {
	const ka = keywords(a);
	const kb = keywords(b);
	if (ka.size === 0 || kb.size === 0) {
		return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
	}
	let shared = 0;
	for (const w of ka) {
		if (kb.has(w)) {
			shared += 1;
		}
	}
	return shared / Math.min(ka.size, kb.size);
};

export const getCharacterMemories = async (characterId: string) => {
	const db = await getRpgDb();
	return db.getAllFromIndex("memories", "characterId", characterId);
};

// Save the notes and commitments from a reply, skipping near-duplicates of what the character already remembers
export const saveMemoriesFromReply = async ({
	characterId,
	reply,
	gameDate,
	conversationId,
	sourceMessageId,
}: {
	characterId: string;
	reply: RpgStructuredReply;
	gameDate: RpgGameDate;
	conversationId: number;
	sourceMessageId: number;
}) => {
	const db = await getRpgDb();
	const existing = await getCharacterMemories(characterId);
	const candidates: Omit<RpgMemory, "id">[] = [
		...reply.commitments.map((c) => ({
			characterId,
			kind: "commitment" as const,
			text: c.description,
			madeBy: c.madeBy,
			dueBy: c.dueBy,
			status: "open" as const,
			significance: 3,
			gameDate,
			createdAtMs: Date.now(),
			conversationId,
			sourceMessageId,
		})),
		...reply.memoryNotes.map((text) => ({
			characterId,
			kind: "note" as const,
			text,
			status: "none" as const,
			significance: 1,
			gameDate,
			createdAtMs: Date.now(),
			conversationId,
			sourceMessageId,
		})),
	];
	let saved = 0;
	for (const memory of candidates) {
		const duplicate = existing.some(
			(m) => m.kind === memory.kind && similarity(m.text, memory.text) >= 0.75,
		);
		if (!duplicate) {
			await db.add("memories", memory);
			existing.push(memory as RpgMemory);
			saved += 1;
		}
	}
	return saved;
};

export const deleteMemoriesFromMessage = async (sourceMessageId: number) => {
	const db = await getRpgDb();
	const tx = db.transaction("memories", "readwrite");
	for await (const cursor of tx.store) {
		if (cursor.value.sourceMessageId === sourceMessageId) {
			await cursor.delete();
		}
	}
	await tx.done;
};

const describe = (m: RpgMemory) => {
	const when = formatGameDate(m.gameDate);
	if (m.kind === "commitment") {
		const who =
			m.madeBy === "player" ? "The GM promised you" : "You promised the GM";
		return `- ${who}: ${m.text} (made ${when}${m.dueBy && m.dueBy !== "unspecified" ? `, due ${m.dueBy}` : ""}${m.status !== "open" ? `, ${m.status}` : ""})`;
	}
	return `- ${m.text} (${when})`;
};

// The memories most relevant to this message, within a token budget. Open commitments always come first, then notes
// ranked by keyword overlap with the message, importance and recency.
export const retrieveMemories = async (
	characterId: string,
	message: string,
	maxTokens: number,
) => {
	const memories = await getCharacterMemories(characterId);
	if (memories.length === 0) {
		return { text: "", count: 0 };
	}
	const messageWords = keywords(message);
	const newestFirst = memories.toSorted(
		(a, b) => b.createdAtMs - a.createdAtMs,
	);
	const scored = newestFirst.map((m, i) => {
		let overlap = 0;
		for (const w of keywords(m.text)) {
			if (messageWords.has(w)) {
				overlap += 1;
			}
		}
		const recency = 1 - i / Math.max(1, newestFirst.length);
		const openCommitment = m.kind === "commitment" && m.status === "open";
		return {
			m,
			score:
				(openCommitment ? 100 : 0) + overlap * 2 + m.significance + recency,
		};
	});
	scored.sort((a, b) => b.score - a.score);

	const lines: string[] = [];
	let used = 0;
	for (const { m } of scored) {
		const line = describe(m);
		const cost = estimateTokens(line) + 1;
		if (used + cost > maxTokens) {
			continue;
		}
		lines.push(line);
		used += cost;
	}
	return { text: lines.join("\n"), count: lines.length };
};
