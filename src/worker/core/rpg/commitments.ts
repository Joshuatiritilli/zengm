// Franchise RPG: commitment follow-through (spec 6.1). When the GM makes a promise, the game works out whether it can
// check it by itself (budget raises, more minutes for a player, a contract extension) and captures a baseline. Promises
// are evaluated against ZenGM's real state, never the model's say-so. Kept and broken promises change the character's
// relationship with the GM and become lasting memories.
//
// Promises the game can't verify (for example "I'll look into a trade") are never judged automatically. Once overdue,
// the character is reminded of them in conversation and can bring them up.

import { PHASE } from "../../../common/constants.ts";
import type {
	RpgCharacter,
	RpgCommitmentCheck,
	RpgGameDate,
	RpgMemory,
} from "../../../common/rpgTypes.ts";
import { g } from "../../util/index.ts";
import { idb } from "../../db/index.ts";
import { getContractSummary } from "../contract/index.ts";
import { getCharacter } from "./characters.ts";
import { getRpgDb } from "./db.ts";
import { detectPlayers } from "./facts.ts";
import { getGameDate } from "./gameStateApi.ts";
import { recordRelationshipEvent } from "./relationships.ts";

// Minimum games after the promise before "more minutes" can be judged, and the gain that counts as kept
const MINUTES_MIN_GAMES = 5;
const MINUTES_GAIN = 3;

type CheckKind = "budget" | "minutes" | "extension" | "manual";

const BUDGET_ITEMS = [
	["scouting", /\bscout/i],
	["coaching", /\bcoach(?:ing)? (?:budget|staff budget)|\bcoaching\b/i],
	["health", /\b(?:health|medical|training staff|trainers?)\b/i],
	["facilities", /\bfacilit/i],
] as const;

// Pure classification, for tests
export const classifyCommitment = (
	text: string,
): {
	kind: CheckKind;
	item?: (typeof BUDGET_ITEMS)[number][0];
} => {
	if (
		/\b(?:budget|spend(?:ing)?|invest(?:ment)?|money|funding)\b/i.test(text)
	) {
		for (const [item, pattern] of BUDGET_ITEMS) {
			if (pattern.test(text)) {
				return { kind: "budget", item };
			}
		}
	}
	if (
		/\b(?:minutes|playing time|start(?:ing)?(?: role| spot)?|more (?:shots|touches|run)|bigger role|in the rotation)\b/i.test(
			text,
		)
	) {
		return { kind: "minutes" };
	}
	if (
		/\b(?:extend|extension|new (?:contract|deal)|re-?sign|long[ -]term deal|max (?:contract|deal))\b/i.test(
			text,
		)
	) {
		return { kind: "extension" };
	}
	return { kind: "manual" };
};

// Turn "before the draft", "by the trade deadline", "end of the season" and similar into a game phase. Unspecified
// promises are due at the end of the current regular season, or next season's if that has passed.
export const parseDue = (
	dueText: string,
	now: { season: number; phase: number },
): { season: number; phase: number } => {
	const text = dueText.toLowerCase();
	let phase: number = PHASE.PLAYOFFS;
	if (/draft/.test(text)) {
		phase = PHASE.DRAFT;
	} else if (/free agency|offseason|summer/.test(text)) {
		phase = PHASE.FREE_AGENCY;
	} else if (/deadline/.test(text)) {
		phase = PHASE.AFTER_TRADE_DEADLINE;
	} else if (/next season/.test(text)) {
		return { season: now.season + 1, phase: PHASE.PLAYOFFS };
	} else if (/camp|preseason/.test(text)) {
		phase = PHASE.REGULAR_SEASON;
	}
	return {
		season: now.phase >= phase ? now.season + 1 : now.season,
		phase,
	};
};

const isPast = (
	due: { season: number; phase: number },
	now: { season: number; phase: number },
) =>
	now.season > due.season ||
	(now.season === due.season && now.phase >= due.phase);

// Season the player's current contract runs through (ignores a pending demand)
const contractExp = (p: Parameters<typeof getContractSummary>[0]) =>
	getContractSummary({ ...p, contractDemand: undefined })?.exp ?? 0;

const regularSeasonMinutes = (p: {
	stats: { season: number; playoffs: boolean; min?: number; gp?: number }[];
}) => {
	let min = 0;
	let gp = 0;
	for (const row of p.stats) {
		if (row.season === g.get("season") && !row.playoffs) {
			min += row.min ?? 0;
			gp += row.gp ?? 0;
		}
	}
	return { min, gp };
};

// Decide how a new commitment will be checked and capture the baseline
export const prepareCommitment = async ({
	text,
	madeBy,
	dueBy,
	character,
}: {
	text: string;
	madeBy: "player" | "character";
	dueBy: string;
	character: RpgCharacter;
}): Promise<Pick<RpgMemory, "check" | "due">> => {
	const now = { season: g.get("season"), phase: g.get("phase") };
	const dueParsed = parseDue(dueBy ?? "", now);
	const due = { ...dueParsed, text: dueBy || "unspecified" };
	if (madeBy !== "player") {
		return { check: { type: "manual" }, due };
	}

	const { kind, item } = classifyCommitment(text);
	let check: RpgCommitmentCheck = { type: "manual" };
	if (kind === "budget" && item) {
		const t = await idb.cache.teams.get(g.get("userTid"));
		if (t) {
			check = { type: "budget", item, baseline: t.budget[item] };
		}
	} else if (kind === "minutes" || kind === "extension") {
		// Which player? The one named in the promise, or the player being talked to.
		const named = await detectPlayers(text);
		const pid = named[0] ?? character.pid;
		const p = pid !== undefined ? await idb.cache.players.get(pid) : undefined;
		if (p && p.tid === g.get("userTid")) {
			if (kind === "minutes") {
				const { min, gp } = regularSeasonMinutes(p);
				check = {
					type: "minutes",
					pid: p.pid,
					baselineMin: min,
					baselineGp: gp,
					baselineAvg: gp > 0 ? min / gp : 0,
				};
			} else {
				check = { type: "extension", pid: p.pid, baselineExp: contractExp(p) };
			}
		}
	}
	return { check, due };
};

// Pure evaluation of one checkable commitment, for tests. "open" means not decided yet.
export const judge = ({
	check,
	pastDue,
	state,
}: {
	check: RpgCommitmentCheck;
	pastDue: boolean;
	state: {
		budgetLevel?: number;
		min?: number;
		gp?: number;
		contractExp?: number;
		onTeam?: boolean;
		season?: number;
	};
}): { status: "open" | "kept" | "broken"; reason?: string } => {
	if (check.type === "manual") {
		return { status: "open" };
	}
	if (check.type === "budget") {
		if (state.budgetLevel !== undefined && state.budgetLevel > check.baseline) {
			return {
				status: "kept",
				reason: `${check.item} budget raised from level ${check.baseline} to ${state.budgetLevel}`,
			};
		}
		return pastDue
			? {
					status: "broken",
					reason: `${check.item} budget was not raised in time`,
				}
			: { status: "open" };
	}
	if (state.onTeam === false) {
		// The GM traded or released the player the promise was about
		return { status: "broken", reason: "the player is no longer on the team" };
	}
	if (check.type === "extension") {
		if (
			state.contractExp !== undefined &&
			state.contractExp > check.baselineExp
		) {
			return {
				status: "kept",
				reason: `contract extended through ${state.contractExp}`,
			};
		}
		return pastDue
			? { status: "broken", reason: "no extension was signed in time" }
			: { status: "open" };
	}
	// minutes
	const games = (state.gp ?? 0) - check.baselineGp;
	if (games <= 0) {
		return pastDue
			? { status: "broken", reason: "he didn't get the promised minutes" }
			: { status: "open" };
	}
	if (games < MINUTES_MIN_GAMES && !pastDue) {
		return { status: "open" };
	}
	const avg = ((state.min ?? 0) - check.baselineMin) / games;
	if (avg >= check.baselineAvg + MINUTES_GAIN) {
		return {
			status: "kept",
			reason: `minutes rose from ${check.baselineAvg.toFixed(1)} to ${avg.toFixed(1)} per game`,
		};
	}
	return pastDue
		? {
				status: "broken",
				reason: `minutes stayed at ${avg.toFixed(1)} per game (were ${check.baselineAvg.toFixed(1)})`,
			}
		: { status: "open" };
};

const currentState = async (check: RpgCommitmentCheck) => {
	if (check.type === "budget") {
		const t = await idb.cache.teams.get(g.get("userTid"));
		return { budgetLevel: t?.budget[check.item] };
	}
	if (check.type === "minutes" || check.type === "extension") {
		const p = await idb.cache.players.get(check.pid);
		if (!p) {
			return { onTeam: false };
		}
		const { min, gp } = regularSeasonMinutes(p);
		return {
			min,
			gp,
			contractExp: contractExp(p),
			onTeam: p.tid === g.get("userTid"),
		};
	}
	return {};
};

const minutesSeasonOver = (check: RpgCommitmentCheck, memory: RpgMemory) =>
	// Minutes baselines are per season; a new season without a decision counts as past due
	check.type === "minutes" && memory.gameDate.season !== g.get("season");

export type CommitmentResolution = {
	memory: RpgMemory;
	characterName: string;
	status: "kept" | "broken";
	reason: string;
};

// Check every open commitment the GM made. Cheap; runs when the office opens and before each conversation.
export const evaluateCommitments = async (): Promise<
	CommitmentResolution[]
> => {
	const db = await getRpgDb();
	const all = await db.getAll("memories");
	const now = { season: g.get("season"), phase: g.get("phase") };
	const resolutions: CommitmentResolution[] = [];
	let gameDate: RpgGameDate | undefined;

	for (const memory of all) {
		if (
			memory.kind !== "commitment" ||
			memory.status !== "open" ||
			memory.madeBy !== "player" ||
			!memory.check ||
			memory.check.type === "manual"
		) {
			continue;
		}
		const pastDue =
			(memory.due ? isPast(memory.due, now) : false) ||
			minutesSeasonOver(memory.check, memory);
		const result = judge({
			check: memory.check,
			pastDue,
			state: await currentState(memory.check),
		});
		if (result.status === "open") {
			continue;
		}
		gameDate ??= await getGameDate();
		const updated: RpgMemory = {
			...memory,
			status: result.status,
			resolvedAt: gameDate,
			resolution: result.reason,
		};
		await db.put("memories", updated);

		const character = await getCharacter(memory.characterId);
		if (character) {
			await recordRelationshipEvent(
				character,
				result.status === "kept" ? "promiseKept" : "promiseBroken",
				`Promise ${result.status}: ${memory.text}`,
			);
			// A lasting memory, so it comes up years later (spec 6.1)
			await db.add("memories", {
				characterId: character.id,
				kind: "note",
				text: `The GM ${result.status === "kept" ? "kept" : "broke"} a promise to you: "${memory.text}" (${result.reason}).`,
				status: "none",
				significance: result.status === "broken" ? 5 : 4,
				gameDate,
				createdAtMs: Date.now(),
			});
			resolutions.push({
				memory: updated,
				characterName: `${character.firstName} ${character.lastName}`,
				status: result.status,
				reason: result.reason ?? "",
			});
		}
	}
	return resolutions;
};

// Open promises past their due date that the game can't check itself. Shown to the character so they can follow up.
export const overduePromises = async (characterId: string) => {
	const db = await getRpgDb();
	const memories = await db.getAllFromIndex(
		"memories",
		"characterId",
		characterId,
	);
	const now = { season: g.get("season"), phase: g.get("phase") };
	return memories.filter(
		(m) =>
			m.kind === "commitment" &&
			m.status === "open" &&
			m.madeBy === "player" &&
			m.due !== undefined &&
			isPast(m.due, now),
	);
};

export const isOverdue = (m: RpgMemory) =>
	m.status === "open" &&
	m.due !== undefined &&
	isPast(m.due, { season: g.get("season"), phase: g.get("phase") });

export const describeDue = (m: RpgMemory) =>
	m.due
		? `${m.due.text !== "unspecified" ? m.due.text : "by season's end"}`
		: "";

