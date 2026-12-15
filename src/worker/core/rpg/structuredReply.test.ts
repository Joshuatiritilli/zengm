import { describe, expect, test } from "vitest";
import { isStructuredReply, parseStructuredReply } from "./structuredReply.ts";

const valid = {
	dialogue: "We should look for a wing.",
	tone: "confident",
	proposedActions: [{ type: "trade", description: "Call around about wings" }],
	commitments: [
		{
			madeBy: "player",
			description: "More minutes for the rookie",
			dueBy: "next month",
		},
	],
	memoryNotes: ["Boss prefers young players"],
};

describe("structured reply validation", () => {
	test("accepts a valid reply", () => {
		expect(isStructuredReply(valid)).toBe(true);
	});

	test("rejects missing or wrongly typed fields", () => {
		expect(isStructuredReply({ ...valid, dialogue: 5 })).toBe(false);
		expect(isStructuredReply({ ...valid, commitments: undefined })).toBe(false);
		expect(
			isStructuredReply({
				...valid,
				commitments: [{ madeBy: "owner", description: "x", dueBy: "y" }],
			}),
		).toBe(false);
		expect(isStructuredReply(null)).toBe(false);
	});

	test("parses JSON split across text blocks and ignores other blocks", () => {
		const text = JSON.stringify(valid);
		const parsed = parseStructuredReply([
			{ type: "thinking", thinking: "", signature: "abc" },
			{ type: "text", text: text.slice(0, 10) },
			{ type: "text", text: text.slice(10) },
		]);
		expect(parsed).toEqual(valid);
	});

	test("throws on invalid JSON", () => {
		expect(() =>
			parseStructuredReply([{ type: "text", text: "Sure! Here's my answer" }]),
		).toThrow("not valid JSON");
	});
});
