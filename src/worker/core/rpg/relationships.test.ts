import { assert, describe, test } from "vitest";
import type { RpgRelationship } from "../../../common/rpgTypes.ts";
import { applyEvent, describeRelationship } from "./relationships.ts";

const date = { season: 2026, phase: 1, phaseText: "", userTeamGamesPlayed: 5 };
const base: RpgRelationship = {
	id: "a|gm",
	fromId: "a",
	toId: "gm",
	trust: 0,
	respect: 0,
	rapport: 0,
	history: [],
};

describe("relationships", () => {
	test("promise outcomes move trust by fixed amounts", () => {
		const kept = applyEvent(base, "promiseKept", "kept", date);
		assert.strictEqual(kept.trust, 10);
		const broken = applyEvent(base, "promiseBroken", "broken", date);
		assert.strictEqual(broken.trust, -15);
		assert.strictEqual(broken.history.length, 1);
	});

	test("values are clamped to -100..100", () => {
		let rel = base;
		for (let i = 0; i < 20; i++) {
			rel = applyEvent(rel, "promiseBroken", "broken", date);
		}
		assert.strictEqual(rel.trust, -100);
	});

	test("conversation mood is capped per game day", () => {
		let rel = base;
		for (let i = 0; i < 10; i++) {
			rel = applyEvent(rel, "conversationWarmer", "Conversation", date);
		}
		assert.strictEqual(rel.rapport, 4);
		const nextDay = { ...date, userTeamGamesPlayed: 6 };
		rel = applyEvent(rel, "conversationWarmer", "Conversation", nextDay);
		assert.strictEqual(rel.rapport, 6);
	});

	test("plain-language description hides numbers", () => {
		const d = describeRelationship({ ...base, trust: 60, rapport: -30 });
		assert.strictEqual(d.trust, "trusts you completely");
		assert.strictEqual(d.rapport, "cool");
	});
});
