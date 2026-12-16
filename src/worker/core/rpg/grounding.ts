// Franchise RPG: game-side checks on what the model claims happened in a conversation. Small models over-report and
// under-report promises, and tend to repeat themselves, so the game verifies these against the actual words instead of
// trusting the model.

import type {
	RpgIdentifiedCommitment,
	RpgStructuredReply,
} from "../../../common/rpgTypes.ts";

const STOP_WORDS = new Set(
	"about above after again against also been before being below between both could does doing down during each from further have having here into itself just more most other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your yours you'll we're it's i'm i'll we'll".split(
		" ",
	),
);

export const keywords = (text: string) =>
	new Set(
		text
			.toLowerCase()
			.replace(/[^\d 'a-z]+/g, " ")
			.split(/\s+/)
			.map((w) => w.replace(/^'+|'+$/g, ""))
			.filter((w) => w.length >= 4 && !STOP_WORDS.has(w)),
	);

// Share of the smaller text's keywords that also appear in the other
export const overlap = (a: string, b: string) => {
	const ka = keywords(a);
	const kb = keywords(b);
	if (ka.size === 0 || kb.size === 0) {
		return 0;
	}
	let shared = 0;
	for (const w of ka) {
		if (kb.has(w)) {
			shared += 1;
		}
	}
	return shared / Math.min(ka.size, kb.size);
};

// Shared keywords over all distinct keywords. Stricter than overlap, used for "is this the same thing"
export const jaccard = (a: string, b: string) => {
	const ka = keywords(a);
	const kb = keywords(b);
	if (ka.size === 0 || kb.size === 0) {
		return 0;
	}
	let shared = 0;
	for (const w of ka) {
		if (kb.has(w)) {
			shared += 1;
		}
	}
	return shared / (ka.size + kb.size - shared);
};

export const splitSentences = (text: string) =>
	text
		.replace(/\s+/g, " ")
		.split(/(?<=[!.?])\s+|\n+/)
		.map((s) => s.trim())
		.filter((s) => s !== "");

// First-person promise language. "I'll think about it" and similar non-commitments are excluded.
const PROMISE_CUE =
	/\b(?:i promise|i guarantee|you have my word|i give you my word|count on me|i(?:'ll| will| am going to|'m going to| plan to| commit to)|we(?:'ll| will| are going to|'re going to)|you(?:'ll| will) (?:get|have|receive))\b/i;
const NON_COMMITTAL =
	/\b(?:i(?:'ll| will) (?:think|consider|see|wonder|ask|need|have to|let you know|get back)|we(?:'ll| will) see|maybe|might|probably not|not sure)\b/i;

export const isPromiseSentence = (sentence: string) =>
	!sentence.trim().endsWith("?") &&
	PROMISE_CUE.test(sentence) &&
	!NON_COMMITTAL.test(sentence);

export const findPromiseSentences = (text: string) =>
	splitSentences(text).filter(isPromiseSentence);

const DUE =
	/\b((?:before|by|after|at|during|until|ahead of|next|this|end of)\s+(?:the\s+)?(?:draft|deadline|trade deadline|season|playoffs|offseason|free agency|game|week|month|year|all-star break|summer|camp|regular season)[^,.;]*)/i;

export const extractDueBy = (sentence: string) =>
	DUE.exec(sentence)?.[1]?.trim() ?? "unspecified";

const tidyQuote = (sentence: string) =>
	sentence.replace(/[\s!.]+$/, "").slice(0, 200);

// Keep only commitments the words actually support, and add player promises the model missed
export const groundCommitments = ({
	reply,
	playerText,
}: {
	reply: RpgStructuredReply;
	playerText: string;
}): RpgIdentifiedCommitment[] => {
	const playerPromises = findPromiseSentences(playerText);
	const characterPromises = findPromiseSentences(reply.dialogue);
	const output: RpgIdentifiedCommitment[] = [];

	const supportedBy = (c: RpgIdentifiedCommitment, sentences: string[]) =>
		sentences.find((s) => overlap(c.description, s) >= 0.34);

	const coveredPlayerSentences = new Set<string>();
	for (const c of reply.commitments) {
		if (c.madeBy === "player") {
			const sentence = supportedBy(c, playerPromises);
			if (sentence) {
				coveredPlayerSentences.add(sentence);
				output.push({
					...c,
					dueBy:
						c.dueBy && c.dueBy !== "unspecified"
							? c.dueBy
							: extractDueBy(sentence),
				});
			}
		} else if (supportedBy(c, characterPromises)) {
			output.push(c);
		}
	}

	// A clear promise from the player that the model didn't record
	for (const sentence of playerPromises) {
		if (!coveredPlayerSentences.has(sentence)) {
			output.push({
				madeBy: "player",
				description: tidyQuote(sentence),
				dueBy: extractDueBy(sentence),
			});
		}
	}

	return output.slice(0, 5);
};

// How much of a new reply restates earlier replies in this conversation. Returns the repeated sentences.
export const findRepetition = (dialogue: string, previous: string[]) => {
	const sentences = splitSentences(dialogue).filter(
		(s) => keywords(s).size >= 3,
	);
	const earlier = previous.flatMap(splitSentences);
	const repeated = sentences.filter((s) =>
		earlier.some((e) => jaccard(s, e) >= 0.5),
	);
	return {
		repeated,
		share: sentences.length > 0 ? repeated.length / sentences.length : 0,
		total: sentences.length,
	};
};

export const isRepetitive = (dialogue: string, previous: string[]) => {
	const { share, total, repeated } = findRepetition(dialogue, previous);
	return {
		repetitive: (total >= 2 && share >= 0.5) || (total === 1 && share === 1),
		repeated,
	};
};

// Words that are often capitalized at the start of a sentence or in basketball talk, never part of a person's name
const NOT_NAMES = new Set(
	"I The We Our Your You He She They It If But And So Let Let's Look Listen Honestly Sure Yes No Okay Ok Well Right Now Then Also That This These Those What Why How When Where Who Hey Boss Coach GM General Manager Head Assistant Owner East West Eastern Western Conference League Finals Playoffs Draft Trade Deadline Free Agency Agent All Star All-Star MVP Rookie Year Season Regular Preseason Summer Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Christmas NBA Mr Mrs Ms Dr".split(
		" ",
	),
);

// Two-word capitalized names in a reply that aren't anyone in this league. Small models sometimes bring in real-world
// players from their training data; the game catches that and asks for a rewrite.
export const findUnknownNames = (
	dialogue: string,
	known: { fullNames: Set<string>; words: Set<string> },
) => {
	const unknown: string[] = [];
	const pattern =
		/\b([A-Z][A-Za-z]+(?:['’-][A-Za-z]+)?)\s+([A-Z][A-Za-z]+(?:['’-][A-Za-z]+)?)\b/g;
	for (const match of dialogue.matchAll(pattern)) {
		const [full, first, last] = match as unknown as [string, string, string];
		if (NOT_NAMES.has(first!) || NOT_NAMES.has(last!)) {
			continue;
		}
		if (known.fullNames.has(full.toLowerCase())) {
			continue;
		}
		if (
			known.words.has(last!.toLowerCase()) ||
			(known.words.has(first!.toLowerCase()) &&
				known.words.has(last!.toLowerCase()))
		) {
			continue;
		}
		if (!unknown.includes(full)) {
			unknown.push(full);
		}
	}
	return unknown;
};

// The 30 real NBA nicknames. In a league with fictional team names, a reply using one of these is wrong unless the
// league really has a team by that name.
const REAL_NBA_NICKNAMES = [
	"Hawks",
	"Celtics",
	"Nets",
	"Hornets",
	"Bulls",
	"Cavaliers",
	"Cavs",
	"Mavericks",
	"Mavs",
	"Nuggets",
	"Pistons",
	"Warriors",
	"Rockets",
	"Pacers",
	"Clippers",
	"Lakers",
	"Grizzlies",
	"Heat",
	"Bucks",
	"Timberwolves",
	"Pelicans",
	"Knicks",
	"Thunder",
	"Magic",
	"76ers",
	"Sixers",
	"Suns",
	"Trail Blazers",
	"Blazers",
	"Kings",
	"Spurs",
	"Raptors",
	"Jazz",
	"Wizards",
];

export const findWrongTeamNames = (
	dialogue: string,
	leagueTeamWords: Set<string>,
) =>
	REAL_NBA_NICKNAMES.filter(
		(name) =>
			!leagueTeamWords.has(name.toLowerCase()) &&
			new RegExp(String.raw`\b${name}\b`).test(dialogue),
	);
