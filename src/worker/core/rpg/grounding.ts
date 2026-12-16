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

// Real-world basketball the model knows from training. The league is its own world, so a reply that brings these up
// (outside a league that actually contains them, such as a real-players league) gets one corrective retry.
const REAL_WORLD_TEAMS =
	"76ers,Bucks,Bulls,Cavaliers,Cavs,Celtics,Clippers,Grizzlies,Hawks,Heat,Hornets,Jazz,Knicks,Lakers,Mavericks,Mavs,Nuggets,Pacers,Pelicans,Pistons,Raptors,Rockets,Sixers,Spurs,Suns,Thunder,Timberwolves,Trail Blazers,Blazers,Warriors,Wizards,Magic,Kings,Nets".split(
		",",
	);
const REAL_WORLD_PEOPLE =
	"LeBron James,LeBron,Stephen Curry,Steph Curry,Kevin Durant,Giannis Antetokounmpo,Giannis,Nikola Jokic,Jokic,Luka Doncic,Luka,Joel Embiid,Embiid,Jayson Tatum,Jaylen Brown,Anthony Davis,Kawhi Leonard,Kawhi,James Harden,Damian Lillard,Jimmy Butler,Devin Booker,Ja Morant,Zion Williamson,Zion,Victor Wembanyama,Wembanyama,Wemby,Shai Gilgeous-Alexander,Anthony Edwards,Kyrie Irving,Paul George,Russell Westbrook,Chris Paul,Trae Young,Donovan Mitchell,Klay Thompson,Draymond Green,Michael Jordan,Kobe Bryant,Kobe,Shaquille O'Neal,Shaq,Tim Duncan,Magic Johnson,Larry Bird,Kareem Abdul-Jabbar,Dirk Nowitzki,Dirk,Steve Kerr,Gregg Popovich,Popovich,Erik Spoelstra,Pat Riley,Phil Jackson,Adam Silver,Woj,Adrian Wojnarowski,Shams Charania,Shams".split(
		",",
	);
const REAL_WORLD_LEAGUE = /\b(?:NBA|WNBA|G League|ESPN|NCAA)\b/;

const escapeRegExp = (s: string) => s.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&");

// Names in the reply that belong to the real world, not this league. knownText is every team and player name in the
// league, so real names are allowed when the league really has them.
export const findOffWorldMentions = (dialogue: string, knownText: string) => {
	const known = knownText.toLowerCase();
	const found: string[] = [];
	for (const name of [...REAL_WORLD_TEAMS, ...REAL_WORLD_PEOPLE]) {
		const re = new RegExp(`(?<![\\w'])${escapeRegExp(name)}(?![\\w'])`);
		if (re.test(dialogue) && !known.includes(name.toLowerCase())) {
			found.push(name);
		}
	}
	const league = REAL_WORLD_LEAGUE.exec(dialogue);
	if (league && !known.includes(league[0].toLowerCase())) {
		found.push(league[0]);
	}
	return found;
};
