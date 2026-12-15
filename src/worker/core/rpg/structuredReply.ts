// Franchise RPG: the structured reply every character turn must end with (spec 25.2), and its validation. Model
// output is treated as an untrusted proposal: anything that doesn't match exactly is rejected.

import type {
	RpgContentBlock,
	RpgStructuredReply,
	RpgTextBlock,
} from "../../../common/rpgTypes.ts";
import { RpgBridgeError } from "./bridgeClient.ts";

const ACTION_TYPES = [
	"trade",
	"contract",
	"roster",
	"scouting",
	"draft",
	"finance",
	"meeting",
	"other",
] as const;

// JSON schema for the final reply of every turn (spec 25.2)
export const REPLY_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: [
		"dialogue",
		"tone",
		"proposedActions",
		"commitments",
		"memoryNotes",
	],
	properties: {
		dialogue: {
			type: "string",
			description: "What the character says to the player, in character.",
		},
		tone: {
			type: "string",
			description:
				"One or two words for the character's emotional tone, like 'confident' or 'concerned'.",
		},
		proposedActions: {
			type: "array",
			description:
				"Concrete actions the character recommends or offers to take. These are only proposals; nothing happens until the player acts.",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["type", "description"],
				properties: {
					type: { type: "string", enum: ACTION_TYPES },
					description: { type: "string" },
				},
			},
		},
		commitments: {
			type: "array",
			description:
				"Promises made in this exchange, by the player to the character or by the character to the player. Empty if none.",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["madeBy", "description", "dueBy"],
				properties: {
					madeBy: { type: "string", enum: ["player", "character"] },
					description: { type: "string" },
					dueBy: {
						type: "string",
						description: "When it should be done, or 'unspecified'.",
					},
				},
			},
		},
		memoryNotes: {
			type: "array",
			description:
				"Short facts worth this character remembering long-term from this exchange (the player's preferences, decisions, tone). Empty if nothing significant.",
			items: { type: "string" },
		},
	},
} as const;

export const isStructuredReply = (x: any): x is RpgStructuredReply =>
	x !== null &&
	typeof x === "object" &&
	typeof x.dialogue === "string" &&
	typeof x.tone === "string" &&
	Array.isArray(x.proposedActions) &&
	x.proposedActions.every(
		(a: any) =>
			a && typeof a.type === "string" && typeof a.description === "string",
	) &&
	Array.isArray(x.commitments) &&
	x.commitments.every(
		(c: any) =>
			c &&
			(c.madeBy === "player" || c.madeBy === "character") &&
			typeof c.description === "string" &&
			typeof c.dueBy === "string",
	) &&
	Array.isArray(x.memoryNotes) &&
	x.memoryNotes.every((n: any) => typeof n === "string");

export const parseStructuredReply = (
	content: RpgContentBlock[],
): RpgStructuredReply => {
	const text = content
		.filter((block): block is RpgTextBlock => block.type === "text")
		.map((block) => block.text)
		.join("");
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new RpgBridgeError(
			"The AI returned a reply that was not valid JSON.",
		);
	}
	if (!isStructuredReply(parsed)) {
		throw new RpgBridgeError(
			"The AI returned a reply that did not match the expected structure.",
		);
	}
	return parsed;
};
