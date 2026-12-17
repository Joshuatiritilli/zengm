import { assert, describe, test } from "vitest";
import {
	dedupeLines,
	estimateTokens,
	fitRecentMessages,
	planBudget,
	trimToTokens,
} from "./context.ts";

describe("context budgeting", () => {
	test("budget never exceeds the context window", () => {
		const budget = planBudget({
			contextWindow: 4096,
			maxResponseTokens: 600,
			systemTokens: 450,
			userTokens: 60,
		});
		const used =
			budget.system +
			60 +
			budget.facts +
			budget.memories +
			budget.summary +
			budget.history +
			600;
		assert.isAtMost(used, 4096);
		assert.isAbove(budget.facts, 0);
		assert.isAbove(budget.history, 0);
	});

	test("trimToTokens fits the budget", () => {
		const text = Array.from(
			{ length: 200 },
			(_, i) => `Line ${i} of facts`,
		).join("\n");
		const trimmed = trimToTokens(text, 100);
		assert.isAtMost(estimateTokens(trimmed), 100);
		assert.isTrue(trimmed.endsWith("..."));
		assert.strictEqual(trimToTokens("short", 100), "short");
	});

	test("fitRecentMessages keeps the newest messages that fit", () => {
		const messages = Array.from({ length: 50 }, (_, i) => ({
			text: `Message number ${i} with some words in it`,
		}));
		const { messages: kept, tokens } = fitRecentMessages(messages, 100);
		assert.isAtMost(tokens, 100);
		assert.strictEqual(kept.at(-1), messages.at(-1));
		assert.isBelow(kept.length, messages.length);
	});

	test("dedupeLines removes repeats", () => {
		assert.deepStrictEqual(dedupeLines(["A", "a ", "B", "", "A"]), ["A", "B"]);
	});
});
