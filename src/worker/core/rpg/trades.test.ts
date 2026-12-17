import { assert, describe, test } from "vitest";
import {
	MAX_RELATIONSHIP_MODIFIER,
	relationshipModifier,
	verdictFor,
} from "./trades.ts";
import { tradeWordsMismatch } from "./grounding.ts";

describe("verdictFor", () => {
	test("uses ZenGM's own thresholds", () => {
		assert.strictEqual(verdictFor(0.1), "accept");
		assert.strictEqual(verdictFor(0), "close");
		assert.strictEqual(verdictFor(-1.9), "close");
		assert.strictEqual(verdictFor(-3), "bad");
		assert.strictEqual(verdictFor(-8), "insulting");
	});
});

describe("relationshipModifier", () => {
	test("is capped, so a relationship can tip a close deal but never a bad one", () => {
		const best = relationshipModifier({
			trust: 100,
			respect: 100,
			rapport: 100,
		});
		const worst = relationshipModifier({
			trust: -100,
			respect: -100,
			rapport: -100,
		});
		assert.strictEqual(best, MAX_RELATIONSHIP_MODIFIER);
		assert.strictEqual(worst, -MAX_RELATIONSHIP_MODIFIER);
		assert.notStrictEqual(verdictFor(-2 + best), "accept");
		assert.strictEqual(verdictFor(-0.5 + best), "accept");
	});
	test("a new, neutral relationship barely matters", () => {
		const m = relationshipModifier({ trust: 0, respect: 5, rapport: 0 });
		assert.isBelow(Math.abs(m), 0.05);
	});
});

describe("tradeWordsMismatch", () => {
	test("catches a GM agreeing to a deal the game rejected", () => {
		assert.isDefined(
			tradeWordsMismatch("You've got a deal, let's do it.", "close"),
		);
		assert.isDefined(tradeWordsMismatch("I'll take that offer.", "bad"));
	});
	test("catches a GM refusing a deal the game accepted", () => {
		assert.isDefined(
			tradeWordsMismatch("No deal. Not enough for me.", "accept"),
		);
	});
	test("allows matching answers", () => {
		assert.isUndefined(
			tradeWordsMismatch("Not a good deal for us. I'd need more value.", "bad"),
		);
		assert.isUndefined(
			tradeWordsMismatch(
				"I can do that. Send it over and we're set.",
				"accept",
			),
		);
	});
});
