// Franchise RPG: persistent characters. Phase 1 only has the Assistant GM; Phase 2 expands this into the full
// character engine (docs/rpg/CHARACTER_SYSTEM.md).

import type { RpgCharacter, RpgPersonality } from "../../../common/rpgTypes.ts";
import { g } from "../../util/index.ts";
import * as random from "../../../common/random.ts";
import player from "../player/index.ts";
import { getRpgDb } from "./db.ts";
import { getGameDate } from "./gameStateApi.ts";

const randomTrait = (mean: number, sd: number) =>
	Math.round(Math.min(100, Math.max(0, random.realGauss(mean, sd))));

const generatePersonality = (): RpgPersonality => ({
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
});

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
	if (p.ambition >= 75) {
		parts.push("openly wants to be a GM someday");
	}
	if (p.temperament <= 35) {
		parts.push("can get short-tempered when things go badly");
	}
	if (p.integrity <= 40) {
		parts.push("will shade the truth to look good");
	}
	return parts.join("; ");
};

const BACKGROUNDS = [
	"Former college video coordinator who worked up through the scouting department.",
	"Spent six years in a rival front office's analytics group before joining this team.",
	"Ex-overseas pro player who moved into player personnel after retiring.",
	"Came from a sports agency, so knows how agents think about contracts.",
	"Long-time pro scout with a deep network of contacts around the league.",
	"Former salary cap specialist at the league office.",
];

export const ASSISTANT_GM_ID = "assistant-gm";

export const getOrCreateAssistantGm = async (): Promise<RpgCharacter> => {
	const db = await getRpgDb();
	const existing = await db.get("characters", ASSISTANT_GM_ID);
	if (existing) {
		return existing;
	}

	const { firstName, lastName } = await player.name();
	const personality = generatePersonality();
	const character: RpgCharacter = {
		id: ASSISTANT_GM_ID,
		role: "assistantGm",
		firstName,
		lastName,
		title: "Assistant General Manager",
		tid: g.get("userTid"),
		personality,
		voice: describeVoice(personality),
		background: random.choice(BACKGROUNDS),
		createdAt: await getGameDate(),
	};
	await db.put("characters", character);
	return character;
};
