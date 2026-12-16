import { assert, describe, test } from "vitest";
import {
	extractPartialDialogue,
	parseResponse,
	ProtocolError,
} from "./protocol.ts";

const reply = (extra: Record<string, unknown> = {}) =>
	JSON.stringify({
		mode: "reply",
		lookups: [],
		dialogue: "We should keep our picks.",
		tone: "firm",
		proposedActions: [],
		commitments: [],
		memoryNotes: [],
		...extra,
	});

describe("parseResponse", () => {
	test("parses a valid reply", () => {
		const parsed = parseResponse(reply(), { allowLookup: true });
		assert.strictEqual(parsed.mode, "reply");
		if (parsed.mode === "reply") {
			assert.strictEqual(parsed.reply.dialogue, "We should keep our picks.");
			assert.strictEqual(parsed.reply.tone, "firm");
		}
	});

	test("handles code fences, think tags and chatter around the JSON", () => {
		const text = `<think>hmm</think>Sure! Here it is:\n\`\`\`json\n${reply()}\n\`\`\`\nAnything else?`;
		const parsed = parseResponse(text, { allowLookup: true });
		assert.strictEqual(parsed.mode, "reply");
	});

	test("fills in missing optional fields", () => {
		const parsed = parseResponse('{"dialogue":"Hi boss."}', {
			allowLookup: true,
		});
		assert.strictEqual(parsed.mode, "reply");
		if (parsed.mode === "reply") {
			assert.deepStrictEqual(parsed.reply.proposedActions, []);
			assert.deepStrictEqual(parsed.reply.commitments, []);
			assert.deepStrictEqual(parsed.reply.memoryNotes, []);
			assert.strictEqual(parsed.reply.tone, "neutral");
		}
	});

	test("rejects invalid JSON and empty dialogue", () => {
		assert.throws(
			() => parseResponse("I think we should trade.", { allowLookup: true }),
			ProtocolError,
		);
		assert.throws(
			() => parseResponse(reply({ dialogue: "  " }), { allowLookup: true }),
			ProtocolError,
		);
		assert.throws(
			() => parseResponse("[1,2]", { allowLookup: true }),
			ProtocolError,
		);
	});

	test("normalizes and caps untrusted lists", () => {
		const parsed = parseResponse(
			reply({
				proposedActions: [
					{ type: "launch_nukes", description: "Do something wild" },
					{ type: "trade", description: "" },
					"garbage",
					...Array.from({ length: 10 }, (_, i) => ({
						type: "trade",
						description: `Offer ${i}`,
					})),
				],
				commitments: [
					{ madeBy: "owner", description: "Not a valid party" },
					{ madeBy: "player", description: "Extend his contract" },
				],
				memoryNotes: ["Prefers defense", 42, ""],
			}),
			{ allowLookup: true },
		);
		assert.strictEqual(parsed.mode, "reply");
		if (parsed.mode === "reply") {
			assert.strictEqual(parsed.reply.proposedActions.length, 5);
			assert.strictEqual(parsed.reply.proposedActions[0]!.type, "other");
			assert.strictEqual(parsed.reply.commitments.length, 1);
			assert.strictEqual(parsed.reply.commitments[0]!.dueBy, "unspecified");
			assert.deepStrictEqual(parsed.reply.memoryNotes, ["Prefers defense"]);
		}
	});

	test("lookups are allowed once, then a reply is required", () => {
		const text = JSON.stringify({
			mode: "lookup",
			lookups: [
				{ type: "player", subject: "John Smith" },
				{ type: "hack_db", subject: "x" },
			],
			dialogue: "",
		});
		const parsed = parseResponse(text, { allowLookup: true });
		assert.strictEqual(parsed.mode, "lookup");
		if (parsed.mode === "lookup") {
			assert.deepStrictEqual(parsed.lookups, [
				{ type: "player", subject: "John Smith" },
			]);
		}
		assert.throws(
			() => parseResponse(text, { allowLookup: false }),
			/No more lookups/,
		);
	});
});

describe("extractPartialDialogue", () => {
	test("reads dialogue from incomplete JSON", () => {
		assert.strictEqual(
			extractPartialDialogue('{"mode":"reply","lookups":[],"di'),
			"",
		);
		assert.strictEqual(
			extractPartialDialogue(
				String.raw`{"mode":"reply","dialogue":"We need a \"real\" cen`,
			),
			'We need a "real" cen',
		);
		assert.strictEqual(
			extractPartialDialogue(
				String.raw`{"dialogue":"Line one\nLine two","tone":"calm"}`,
			),
			"Line one\nLine two",
		);
		// Incomplete escape at the end is held back
		assert.strictEqual(
			extractPartialDialogue(String.raw`{"dialogue":"Caf\u00`),
			"Caf",
		);
	});
});
