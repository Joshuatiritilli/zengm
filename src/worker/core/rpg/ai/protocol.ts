// Franchise RPG: the structured JSON protocol every character reply uses. It works the same with any provider, so it
// doesn't depend on native tool calling, which small local models do unreliably. A reply is either:
//
// - mode "lookup": the character asks the game for specific information (validated, then answered by game code), or
// - mode "reply": what the character says, plus proposals the game may act on after validation.
//
// Model output is untrusted. Everything here is validated and normalized before use.

import type {
	RpgProposedAction,
	RpgStructuredReply,
} from "../../../../common/rpgTypes.ts";

export const LOOKUP_TYPES = [
	"roster",
	"player",
	"standings",
	"schedule",
	"finances",
	"picks",
	"news",
	"freeagents",
] as const;
export type LookupType = (typeof LOOKUP_TYPES)[number];

export const ACTION_TYPES = [
	"trade",
	"contract",
	"roster",
	"scouting",
	"draft",
	"finance",
	"meeting",
	"other",
] as const;

export const MAX_LIST_ITEMS = 5;
const MAX_TEXT = 300;
const MAX_DIALOGUE = 4000;

// Property order matters: grammar-constrained local models generate fields in this order, and putting "dialogue"
// early lets the game stream it to the screen while the rest is still being written.
export const RESPONSE_SCHEMA = {
	type: "object",
	properties: {
		mode: { type: "string", enum: ["reply", "lookup"] },
		lookups: {
			type: "array",
			items: {
				type: "object",
				properties: {
					type: { type: "string", enum: [...LOOKUP_TYPES] },
					subject: { type: "string" },
				},
				required: ["type", "subject"],
				additionalProperties: false,
			},
		},
		dialogue: { type: "string" },
		tone: { type: "string" },
		feeling: { type: "string", enum: ["warmer", "same", "cooler"] },
		proposedActions: {
			type: "array",
			items: {
				type: "object",
				properties: {
					type: { type: "string", enum: [...ACTION_TYPES] },
					description: { type: "string" },
				},
				required: ["type", "description"],
				additionalProperties: false,
			},
		},
		commitments: {
			type: "array",
			items: {
				type: "object",
				properties: {
					madeBy: { type: "string", enum: ["player", "character"] },
					description: { type: "string" },
					dueBy: { type: "string" },
				},
				required: ["madeBy", "description", "dueBy"],
				additionalProperties: false,
			},
		},
		memoryNotes: { type: "array", items: { type: "string" } },
	},
	required: [
		"mode",
		"lookups",
		"dialogue",
		"tone",
		"feeling",
		"proposedActions",
		"commitments",
		"memoryNotes",
	],
	additionalProperties: false,
} as const;

// Compact description of the format for the prompt (some providers can't enforce a schema, and small models follow
// an example better than a schema anyway)
export const FORMAT_INSTRUCTIONS = `Respond with only one JSON object, no other text:
{"mode":"reply","lookups":[],"dialogue":"what you say","tone":"one word","feeling":"warmer|same|cooler","proposedActions":[{"type":"trade|contract|roster|scouting|draft|finance|meeting|other","description":"..."}],"commitments":[{"madeBy":"player|character","description":"...","dueBy":"when, or unspecified"}],"memoryNotes":["lasting fact worth remembering"]}
- Use "mode":"lookup" with "lookups" like [{"type":"player","subject":"player name"}] only if you need information that is not in GAME FACTS. Types: roster (subject: team), player (subject: name), standings, schedule (subject: team), finances (subject: team), picks (subject: team), news, freeagents. Leave dialogue empty when looking up.
- "feeling": how you feel about the GM after this message. Usually "same".
- proposedActions, commitments and memoryNotes may be empty lists. Only record commitments someone actually made.`;

export type LookupRequest = { type: LookupType; subject: string };

export type ParsedResponse =
	| { mode: "lookup"; lookups: LookupRequest[] }
	| { mode: "reply"; reply: RpgStructuredReply };

export class ProtocolError extends Error {}

const cleanText = (x: unknown, max = MAX_TEXT) =>
	typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "";

// Pull a JSON object out of model text: handles code fences and chatter around the object
export const extractJson = (text: string): unknown => {
	let candidate = text.trim();
	const fence = /```(?:json)?\s*([\S\s]*?)```/i.exec(candidate);
	if (fence) {
		candidate = fence[1]!.trim();
	}
	// Some models wrap reasoning in <think> tags even when asked not to
	candidate = candidate.replace(/<think>[\S\s]*?<\/think>/gi, "").trim();
	try {
		return JSON.parse(candidate);
	} catch {
		const start = candidate.indexOf("{");
		const end = candidate.lastIndexOf("}");
		if (start >= 0 && end > start) {
			try {
				return JSON.parse(candidate.slice(start, end + 1));
			} catch {
				// fall through
			}
		}
	}
	throw new ProtocolError("The reply was not valid JSON.");
};

// Validate and normalize. Missing optional fields get defaults; anything malformed is dropped or rejected.
export const parseResponse = (
	text: string,
	{ allowLookup }: { allowLookup: boolean },
): ParsedResponse => {
	const raw: any = extractJson(text);
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new ProtocolError("The reply must be a JSON object.");
	}

	const lookups: LookupRequest[] = Array.isArray(raw.lookups)
		? raw.lookups
				.filter(
					(l: any) =>
						l &&
						typeof l === "object" &&
						(LOOKUP_TYPES as readonly string[]).includes(l.type),
				)
				.slice(0, 3)
				.map((l: any) => ({
					type: l.type as LookupType,
					subject: cleanText(l.subject, 80),
				}))
		: [];

	const dialogue = cleanText(raw.dialogue, MAX_DIALOGUE);
	const wantsLookup =
		raw.mode === "lookup" || (dialogue === "" && lookups.length > 0);

	if (wantsLookup && lookups.length > 0 && allowLookup) {
		return { mode: "lookup", lookups };
	}

	if (dialogue === "") {
		throw new ProtocolError(
			allowLookup
				? 'The reply had no "dialogue". Write what the character says.'
				: 'No more lookups are possible. Set "mode" to "reply" and write the "dialogue" using the facts you have.',
		);
	}

	const proposedActions: RpgProposedAction[] = Array.isArray(
		raw.proposedActions,
	)
		? raw.proposedActions
				.filter((a: any) => a && typeof a === "object")
				.map((a: any) => ({
					type: (ACTION_TYPES as readonly string[]).includes(a.type)
						? a.type
						: "other",
					description: cleanText(a.description),
				}))
				.filter((a: RpgProposedAction) => a.description !== "")
				.slice(0, MAX_LIST_ITEMS)
		: [];

	const commitments = Array.isArray(raw.commitments)
		? raw.commitments
				.filter(
					(c: any) =>
						c &&
						typeof c === "object" &&
						(c.madeBy === "player" || c.madeBy === "character"),
				)
				.map((c: any) => ({
					madeBy: c.madeBy as "player" | "character",
					description: cleanText(c.description),
					dueBy: cleanText(c.dueBy, 80) || "unspecified",
				}))
				.filter((c: { description: string }) => c.description !== "")
				.slice(0, MAX_LIST_ITEMS)
		: [];

	const memoryNotes = Array.isArray(raw.memoryNotes)
		? raw.memoryNotes
				.map((n: unknown) => cleanText(n))
				.filter((n: string) => n !== "")
				.slice(0, MAX_LIST_ITEMS)
		: [];

	return {
		mode: "reply",
		reply: {
			dialogue,
			tone: cleanText(raw.tone, 30) || "neutral",
			feeling:
				raw.feeling === "warmer" || raw.feeling === "cooler"
					? raw.feeling
					: "same",
			proposedActions,
			commitments,
			memoryNotes,
		},
	};
};

// Read the "dialogue" string out of a JSON object that is still being streamed, so the UI can show it as it's written
export const extractPartialDialogue = (partial: string) => {
	const match = /"dialogue"\s*:\s*"/.exec(partial);
	if (!match) {
		return "";
	}
	let output = "";
	for (let i = match.index + match[0].length; i < partial.length; i++) {
		const char = partial[i]!;
		if (char === '"') {
			break;
		}
		if (char === "\\") {
			const next = partial[i + 1];
			if (next === undefined) {
				break;
			}
			if (next === "u") {
				const hex = partial.slice(i + 2, i + 6);
				if (hex.length < 4) {
					break;
				}
				output += String.fromCharCode(Number.parseInt(hex, 16));
				i += 5;
				continue;
			}
			output += next === "n" ? "\n" : next === "t" ? "\t" : next;
			i += 1;
			continue;
		}
		output += char;
	}
	return output;
};
