import { assert, describe, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import { classifyCommitment, judge, parseDue } from "./commitments.ts";

describe("classifyCommitment", () => {
	test("recognizes checkable promises", () => {
		assert.deepStrictEqual(
			classifyCommitment("I'll get you more scouting budget before the draft"),
			{ kind: "budget", item: "scouting" },
		);
		assert.strictEqual(
			classifyCommitment("I'll invest in better facilities").item,
			"facilities",
		);
		assert.strictEqual(
			classifyCommitment("You'll get more minutes after the break").kind,
			"minutes",
		);
		assert.strictEqual(
			classifyCommitment("We will sign you to an extension this summer").kind,
			"extension",
		);
		assert.strictEqual(
			classifyCommitment("I'll look into a trade for a center").kind,
			"manual",
		);
	});
});

describe("parseDue", () => {
	const midSeason = { season: 2026, phase: PHASE.REGULAR_SEASON };
	test("maps phrases to phases", () => {
		assert.deepStrictEqual(parseDue("before the draft", midSeason), {
			season: 2026,
			phase: PHASE.DRAFT,
		});
		assert.deepStrictEqual(parseDue("by the trade deadline", midSeason), {
			season: 2026,
			phase: PHASE.AFTER_TRADE_DEADLINE,
		});
		assert.deepStrictEqual(parseDue("unspecified", midSeason), {
			season: 2026,
			phase: PHASE.PLAYOFFS,
		});
	});
	test("rolls over to next season once that point has passed", () => {
		assert.deepStrictEqual(
			parseDue("before the draft", { season: 2026, phase: PHASE.FREE_AGENCY }),
			{ season: 2027, phase: PHASE.DRAFT },
		);
	});
});

describe("judge", () => {
	const budget = { type: "budget", item: "scouting", baseline: 30 } as const;
	test("budget promise", () => {
		assert.strictEqual(
			judge({ check: budget, pastDue: false, state: { budgetLevel: 30 } })
				.status,
			"open",
		);
		assert.strictEqual(
			judge({ check: budget, pastDue: false, state: { budgetLevel: 40 } })
				.status,
			"kept",
		);
		assert.strictEqual(
			judge({ check: budget, pastDue: true, state: { budgetLevel: 30 } })
				.status,
			"broken",
		);
	});

	const minutes = {
		type: "minutes",
		pid: 1,
		baselineMin: 100,
		baselineGp: 10,
		baselineAvg: 10,
	} as const;
	test("minutes promise needs enough games and a real increase", () => {
		assert.strictEqual(
			judge({
				check: minutes,
				pastDue: false,
				state: { min: 130, gp: 12, onTeam: true },
			}).status,
			"open",
		);
		assert.strictEqual(
			judge({
				check: minutes,
				pastDue: false,
				state: { min: 175, gp: 15, onTeam: true },
			}).status,
			"kept",
		);
		assert.strictEqual(
			judge({
				check: minutes,
				pastDue: true,
				state: { min: 155, gp: 15, onTeam: true },
			}).status,
			"broken",
		);
	});

	test("trading the player breaks a promise made to him", () => {
		assert.strictEqual(
			judge({
				check: { type: "extension", pid: 1, baselineExp: 2027 },
				pastDue: false,
				state: { onTeam: false },
			}).status,
			"broken",
		);
	});

	test("extension promise", () => {
		const check = { type: "extension", pid: 1, baselineExp: 2027 } as const;
		assert.strictEqual(
			judge({
				check,
				pastDue: false,
				state: { contractExp: 2031, onTeam: true },
			}).status,
			"kept",
		);
	});

	test("manual promises are never judged automatically", () => {
		assert.strictEqual(
			judge({ check: { type: "manual" }, pastDue: true, state: {} }).status,
			"open",
		);
	});
});
