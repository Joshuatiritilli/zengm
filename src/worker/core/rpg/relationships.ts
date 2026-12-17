// Franchise RPG: directional relationships (spec 5.4). A character's view of the GM is separate from anything else.
// Values run from -100 to 100 and only move through the bounded events below. The model can't set them: at most it
// reports whether the character feels warmer or cooler after a message, which moves rapport by 2.

import {
	RPG_PLAYER_ID,
	type RpgCharacter,
	type RpgGameDate,
	type RpgRelationship,
} from "../../../common/rpgTypes.ts";
import { getRpgDb } from "./db.ts";
import { getGameDate } from "./gameStateApi.ts";

type Change = { trust?: number; respect?: number; rapport?: number };

// Every way a relationship can change, with fixed, bounded amounts
export const RELATIONSHIP_EVENTS = {
	conversationWarmer: { rapport: 2 },
	conversationCooler: { rapport: -2 },
	promiseKept: { trust: 10, respect: 3, rapport: 3 },
	promiseBroken: { trust: -15, respect: -5, rapport: -5 },
	tradeCompleted: { trust: 5, respect: 3, rapport: 4 },
	tradeLowball: { respect: -3 },
} satisfies Record<string, Change>;

export type RelationshipEvent = keyof typeof RELATIONSHIP_EVENTS;

const MAX_HISTORY = 30;
// Conversation mood can't move rapport more than this per game day, so a chatty session can't farm it
const MAX_CONVERSATION_RAPPORT_PER_DAY = 4;

const clamp = (x: number) => Math.max(-100, Math.min(100, Math.round(x)));

const startingValues = (c: RpgCharacter): Change => {
	switch (c.role) {
		case "assistantGm":
			return { trust: 20, respect: 20, rapport: 15 };
		case "headCoach":
			return { trust: 10, respect: 15, rapport: 5 };
		case "owner":
			return { trust: 15, respect: 10, rapport: 5 };
		case "player":
			return {
				trust: 0,
				respect: 5,
				rapport: c.personality.loyalty >= 70 ? 10 : 0,
			};
		default:
			return { trust: 0, respect: 5, rapport: 0 };
	}
};

const relationshipId = (fromId: string, toId: string) => `${fromId}|${toId}`;

export const getRelationship = async (
	character: RpgCharacter,
	toId = RPG_PLAYER_ID,
): Promise<RpgRelationship> => {
	const db = await getRpgDb();
	const existing = await db.get(
		"relationships",
		relationshipId(character.id, toId),
	);
	if (existing) {
		return existing;
	}
	const start = startingValues(character);
	return {
		id: relationshipId(character.id, toId),
		fromId: character.id,
		toId,
		trust: start.trust ?? 0,
		respect: start.respect ?? 0,
		rapport: start.rapport ?? 0,
		history: [],
	};
};

const sameDay = (a: RpgGameDate, b: RpgGameDate) =>
	a.season === b.season &&
	a.phase === b.phase &&
	a.userTeamGamesPlayed === b.userTeamGamesPlayed;

// Pure part, for tests: apply an event to a relationship
export const applyEvent = (
	rel: RpgRelationship,
	event: RelationshipEvent,
	reason: string,
	gameDate: RpgGameDate,
): RpgRelationship => {
	const change: Change = { ...RELATIONSHIP_EVENTS[event] };

	if (event === "conversationWarmer" || event === "conversationCooler") {
		const usedToday = rel.history
			.filter(
				(h) =>
					sameDay(h.gameDate, gameDate) && h.reason.startsWith("Conversation"),
			)
			.reduce((sum, h) => sum + Math.abs(h.rapport ?? 0), 0);
		const room = Math.max(0, MAX_CONVERSATION_RAPPORT_PER_DAY - usedToday);
		if (room === 0) {
			return rel;
		}
		change.rapport = Math.sign(change.rapport!) * Math.min(room, 2);
	}

	return {
		...rel,
		trust: clamp(rel.trust + (change.trust ?? 0)),
		respect: clamp(rel.respect + (change.respect ?? 0)),
		rapport: clamp(rel.rapport + (change.rapport ?? 0)),
		history: [...rel.history, { gameDate, reason, ...change }].slice(
			-MAX_HISTORY,
		),
	};
};

export const recordRelationshipEvent = async (
	character: RpgCharacter,
	event: RelationshipEvent,
	reason: string,
	toId = RPG_PLAYER_ID,
) => {
	const db = await getRpgDb();
	const rel = await getRelationship(character, toId);
	const updated = applyEvent(rel, event, reason, await getGameDate());
	if (updated !== rel) {
		await db.put("relationships", updated);
	}
	return updated;
};

const word = (x: number, words: [string, string, string, string, string]) =>
	x >= 50
		? words[4]
		: x >= 20
			? words[3]
			: x > -20
				? words[2]
				: x > -50
					? words[1]
					: words[0];

// Plain-language description, for the prompt and the UI. The numbers stay hidden.
export const describeRelationship = (rel: RpgRelationship) => ({
	trust: word(rel.trust, [
		"deep distrust",
		"wary",
		"neutral",
		"trusts you",
		"trusts you completely",
	]),
	respect: word(rel.respect, [
		"no respect",
		"doubtful",
		"neutral",
		"respects you",
		"great respect",
	]),
	rapport: word(rel.rapport, ["hostile", "cool", "neutral", "warm", "close"]),
});

export const relationshipPromptLine = (rel: RpgRelationship) => {
	const d = describeRelationship(rel);
	return `How you feel about the GM: trust: ${d.trust}; respect: ${d.respect}; rapport: ${d.rapport}. Let this shape your tone and how much you open up.`;
};
