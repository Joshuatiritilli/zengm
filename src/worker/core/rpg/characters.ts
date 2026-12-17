// Franchise RPG: persistent characters (spec 5). A registry of everyone the player can talk to, created on demand the
// first time they're needed: the Assistant GM, the head coach, the owner, every other team's GM, and players (linked to
// ZenGM players by pid). See docs/rpg/CHARACTER_SYSTEM.md.

import type {
	RpgCharacter,
	RpgCharacterRole,
	RpgContact,
	RpgPersonality,
} from "../../../common/rpgTypes.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import * as random from "../../../common/random.ts";
import player from "../player/index.ts";
import { getRpgDb } from "./db.ts";
import { getGameDate } from "./gameStateApi.ts";

const randomTrait = (mean: number, sd: number) =>
	Math.round(Math.min(100, Math.max(0, random.realGauss(mean, sd))));

const generatePersonality = (
	adjust: Partial<Record<keyof RpgPersonality, number>> = {},
): RpgPersonality => {
	const p: RpgPersonality = {
		ambition: randomTrait(65, 15),
		loyalty: randomTrait(60, 15),
		ego: randomTrait(45, 18),
		integrity: randomTrait(65, 15),
		competitiveness: randomTrait(65, 15),
		patience: randomTrait(50, 18),
		riskTolerance: randomTrait(50, 18),
		temperament: randomTrait(55, 18),
		intelligence: randomTrait(70, 12),
		charisma: randomTrait(55, 18),
		empathy: randomTrait(55, 18),
		independence: randomTrait(50, 18),
		mediaSensitivity: randomTrait(45, 18),
	};
	for (const [key, delta] of Object.entries(adjust)) {
		const k = key as keyof RpgPersonality;
		p[k] = Math.min(100, Math.max(0, p[k] + delta!));
	}
	return p;
};

// Turn hidden numeric traits into a description the model can act on, without revealing the numbers
const describeVoice = (p: RpgPersonality) => {
	const parts: string[] = [];
	parts.push(
		p.intelligence >= 75
			? "sharp and analytical, quick to cite numbers"
			: "practical, more gut feel than spreadsheets",
	);
	if (p.charisma >= 65) {
		parts.push("personable and easy to talk to");
	} else if (p.charisma <= 40) {
		parts.push("a bit dry and terse");
	}
	if (p.independence >= 65) {
		parts.push("has strong opinions and pushes back when they disagree");
	} else if (p.independence <= 35) {
		parts.push("tends to defer to the boss, though will flag clear risks");
	}
	if (p.riskTolerance >= 65) {
		parts.push("likes bold moves");
	} else if (p.riskTolerance <= 35) {
		parts.push("cautious, wary of big swings");
	}
	if (p.patience <= 35) {
		parts.push("impatient with slow rebuilds");
	} else if (p.patience >= 65) {
		parts.push("believes in long-term building");
	}
	if (p.ego >= 70) {
		parts.push("proud, likes to be recognized");
	}
	if (p.empathy >= 70) {
		parts.push("warm and considerate");
	}
	if (p.temperament <= 35) {
		parts.push("can get short-tempered when things go badly");
	}
	if (p.integrity <= 40) {
		parts.push("will shade the truth to look good");
	}
	return parts.join("; ");
};

const pick = <T>(list: T[]) => random.choice(list);

const AGM_BACKGROUNDS = [
	"Former college video coordinator who worked up through the scouting department.",
	"Spent six years in a rival front office's analytics group before joining this team.",
	"Ex-overseas pro player who moved into player personnel after retiring.",
	"Came from a sports agency, so knows how agents think about contracts.",
	"Long-time pro scout with a deep network of contacts around the league.",
	"Former salary cap specialist at the league office.",
];
const COACH_BACKGROUNDS = [
	"Longtime assistant who finally got the head job here. Defense-first teacher.",
	"Former point guard who played ten pro seasons. Players' coach, likes pace and space.",
	"Successful college coach in his first pro head job. Organized, demanding.",
	"Veteran coach on his third team. Has seen everything and says so.",
	"Former video coordinator who rose through the ranks. Analytical, big on development.",
];
const OWNER_BACKGROUNDS = [
	"Made a fortune in commercial real estate. Bought the team as a legacy project.",
	"Tech founder who sold a company and wants a modern, data-driven franchise.",
	"Heir to a regional grocery chain. Cares about the community and the balance sheet.",
	"Private equity investor. Treats the team as an asset that should grow in value.",
	"Former minority owner who bought out the partners. Emotional about wins and losses.",
];
const GM_BACKGROUNDS = [
	"Former scout who became a GM through player evaluation.",
	"Analytics executive known for creative trades.",
	"Ex-player turned executive, values toughness and experience.",
	"Former agent, a hard negotiator.",
	"Cap expert who loves flexibility and draft picks.",
	"Old-school basketball lifer with lots of league relationships.",
];

const OWNER_MOTIVATIONS = [
	["Win a championship", "Protect the franchise's value", "Keep fans engaged"],
	[
		"Increase profitability",
		"Avoid the luxury tax",
		"Build a winner the city loves",
	],
	[
		"Establish a personal legacy",
		"Win now",
		"Stay in the headlines for good reasons",
	],
];
const COACH_MOTIVATIONS = [
	["Win games now", "Secure a contract extension", "Get more veteran talent"],
	[
		"Develop young players",
		"Build a defensive identity",
		"Have a say in roster moves",
	],
	[
		"Prove he belongs as a head coach",
		"Get a reliable rotation",
		"Avoid being blamed for losses",
	],
];

const playerTitle = (p: { ratings: { pos: string }[] }) =>
	`Player (${p.ratings.at(-1)?.pos ?? "?"})`;

const teamName = async (tid: number) => {
	const t = await idb.cache.teams.get(tid);
	return t ? `${t.region} ${t.name}` : "a team";
};

export const ASSISTANT_GM_ID = "assistant-gm";
export const HEAD_COACH_ID = "head-coach";
export const OWNER_ID = "owner";
export const rivalGmId = (tid: number) => `gm-${tid}`;
export const playerCharacterId = (pid: number) => `player-${pid}`;

type Spec = Omit<RpgCharacter, "createdAt" | "voice">;

// Build a new character from its id. Returns undefined for ids that don't refer to anyone real.
const generate = async (id: string): Promise<Spec | undefined> => {
	const userTid = g.get("userTid");
	if (id === ASSISTANT_GM_ID || id === HEAD_COACH_ID || id === OWNER_ID) {
		const { firstName, lastName } = await player.name();
		if (id === ASSISTANT_GM_ID) {
			return {
				id,
				role: "assistantGm",
				firstName,
				lastName,
				title: "Assistant General Manager",
				tid: userTid,
				personality: generatePersonality(),
				background: pick(AGM_BACKGROUNDS),
				motivations: pick([
					[
						"Help the team win",
						"Become a GM someday",
						"Be trusted with real responsibility",
					],
					[
						"Build a sustainable contender",
						"Earn the GM's trust",
						"Protect the team's cap health",
					],
				]),
				knowledge: "internal",
			};
		}
		if (id === HEAD_COACH_ID) {
			return {
				id,
				role: "headCoach",
				firstName,
				lastName,
				title: "Head Coach",
				tid: userTid,
				personality: generatePersonality({ competitiveness: 15, ego: 10 }),
				background: pick(COACH_BACKGROUNDS),
				motivations: pick(COACH_MOTIVATIONS),
				knowledge: "internal",
			};
		}
		return {
			id,
			role: "owner",
			firstName,
			lastName,
			title: "Owner",
			tid: userTid,
			personality: generatePersonality({
				ego: 15,
				independence: 15,
				patience: -10,
			}),
			background: pick(OWNER_BACKGROUNDS),
			motivations: pick(OWNER_MOTIVATIONS),
			knowledge: "internal",
		};
	}

	const gmMatch = /^gm-(\d+)$/.exec(id);
	if (gmMatch) {
		const tid = Number(gmMatch[1]);
		const t = await idb.cache.teams.get(tid);
		if (!t || t.disabled || tid === userTid) {
			return;
		}
		const { firstName, lastName } = await player.name();
		return {
			id,
			role: "rivalGm",
			firstName,
			lastName,
			title: `General Manager, ${t.region} ${t.name}`,
			tid,
			personality: generatePersonality({ competitiveness: 10 }),
			background: pick(GM_BACKGROUNDS),
			motivations:
				t.strategy === "rebuilding"
					? [
							"Collect young talent and draft picks",
							"Clear long contracts",
							"Win trades",
						]
					: [
							"Win now",
							"Add proven players for the playoff push",
							"Win trades",
						],
			knowledge: "external",
		};
	}

	const playerMatch = /^player-(\d+)$/.exec(id);
	if (playerMatch) {
		const pid = Number(playerMatch[1]);
		const p = await idb.cache.players.get(pid);
		if (!p) {
			return;
		}
		const traits = p.moodTraits ?? [];
		const motivations: string[] = [];
		if (traits.includes("W")) {
			motivations.push("Win a championship");
		}
		if (traits.includes("$")) {
			motivations.push("Maximize career earnings");
		}
		if (traits.includes("F")) {
			motivations.push("Be a star and get recognition");
		}
		if (traits.includes("L")) {
			motivations.push("Stay loyal to a team that is loyal to him");
		}
		motivations.push("Earn a bigger role");
		return {
			id,
			role: "player",
			firstName: p.firstName,
			lastName: p.lastName,
			title: playerTitle(p),
			tid: p.tid,
			pid,
			personality: generatePersonality({
				ego: traits.includes("F") ? 20 : 0,
				mediaSensitivity: traits.includes("F") ? 20 : 0,
				loyalty: traits.includes("L") ? 25 : -5,
				competitiveness: traits.includes("W") ? 20 : 0,
			}),
			background: `${p.college ? `Played college ball at ${p.college}. ` : ""}${p.draft.round > 0 ? `Drafted in ${p.draft.year}, round ${p.draft.round}.` : "Went undrafted."}`,
			motivations: motivations.slice(0, 3),
			knowledge: "player",
		};
	}
	return undefined;
};

// Characters saved before Phase 2 lack some fields
const upgrade = (c: RpgCharacter): RpgCharacter => ({
	...c,
	motivations: c.motivations ?? [
		"Help the team win",
		"Become a GM someday",
		"Be trusted with real responsibility",
	],
	knowledge: c.knowledge ?? "internal",
});

export const getCharacter = async (
	id: string,
): Promise<RpgCharacter | undefined> => {
	const db = await getRpgDb();
	const existing = await db.get("characters", id);
	if (existing) {
		const character = upgrade(existing);
		// Players move between teams; ZenGM is the source of truth for where they are
		if (character.pid !== undefined) {
			const p = await idb.cache.players.get(character.pid);
			if (p && p.tid !== character.tid) {
				character.tid = p.tid;
				await db.put("characters", character);
			}
		}
		return character;
	}
	const spec = await generate(id);
	if (!spec) {
		return undefined;
	}
	const character: RpgCharacter = {
		...spec,
		voice: describeVoice(spec.personality),
		createdAt: await getGameDate(),
	};
	await db.put("characters", character);
	return character;
};

export const getOrCreateAssistantGm = async () =>
	(await getCharacter(ASSISTANT_GM_ID))!;

export const characterName = (c: RpgCharacter) =>
	`${c.firstName} ${c.lastName}`;

// Everyone the player can contact right now. Characters not met yet are listed with placeholder names and created on
// first contact (players and existing characters use their real names).
export const listContacts = async (): Promise<RpgContact[]> => {
	const db = await getRpgDb();
	const known = new Map(
		(await db.getAll("characters")).map((c) => [c.id, c] as const),
	);
	const userTid = g.get("userTid");
	const contacts: RpgContact[] = [];
	const add = (
		id: string,
		role: RpgCharacterRole,
		fallbackName: string,
		title: string,
		group: RpgContact["group"],
	) => {
		const c = known.get(id);
		contacts.push({
			id,
			role,
			name: c ? characterName(c) : fallbackName,
			title: c?.title ?? title,
			group,
			exists: !!c,
		});
	};
	add(
		ASSISTANT_GM_ID,
		"assistantGm",
		"Assistant GM",
		"Assistant General Manager",
		"Your staff",
	);
	add(HEAD_COACH_ID, "headCoach", "Head Coach", "Head Coach", "Your staff");
	add(OWNER_ID, "owner", "Owner", "Owner", "Ownership");

	const players = await idb.cache.players.indexGetAll("playersByTid", userTid);
	players.sort(
		(a, b) => (b.ratings.at(-1)?.ovr ?? 0) - (a.ratings.at(-1)?.ovr ?? 0),
	);
	for (const p of players) {
		contacts.push({
			id: playerCharacterId(p.pid),
			role: "player",
			name: `${p.firstName} ${p.lastName}`,
			title: playerTitle(p),
			group: "Your players",
			exists: known.has(playerCharacterId(p.pid)),
		});
	}

	const teams = await idb.cache.teams.getAll();
	for (const t of teams) {
		if (t.tid !== userTid && !t.disabled) {
			add(
				rivalGmId(t.tid),
				"rivalGm",
				`${t.region} ${t.name} GM`,
				`General Manager, ${t.region} ${t.name}`,
				"Other GMs",
			);
		}
	}
	return contacts;
};

export { teamName };
