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

const escapeRegExp = (s: string) =>
	s.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

// Names in the reply that belong to the real world, not this league. knownText is every team and player name in the
// league, so real names are allowed when the league really has them.
export const findOffWorldMentions = (dialogue: string, knownText: string) => {
	const known = knownText.toLowerCase();
	const found: string[] = [];
	for (const name of [...REAL_WORLD_TEAMS, ...REAL_WORLD_PEOPLE]) {
		const re = new RegExp(String.raw`(?<![\w'])${escapeRegExp(name)}(?![\w'])`);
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

export type LeaguePlayerRef = { name: string; lastName: string; tid: number };
export type LeagueTeamRef = { tid: number; names: string[] };

const TEAM_TALK_SKIP =
	/\b(?:former(?:ly)?|used to|trad(?:e|ed|es|ing)|deal|offer|acquir\w*|sign(?:ed|s|ing)?|join\w*|waiv\w*|release\w*|draft\w*|could|would|might|if)\b/i;
const POSITION = String.raw`(?:(?:star|starting|guard|forward|center|big man|point guard|shooting guard|small forward|power forward|rookie|veteran|captain|sixth man)\s+)?`;

// Players the reply puts on the wrong team, like "LeBron James of the Lakers" when he plays elsewhere in this league.
// Real-player names make small models reach for the real rosters. Only clear "player of/on/with team" phrasing counts,
// and sentences about trades, signings or hypotheticals are left alone.
export const findTeamMismatches = (
	dialogue: string,
	players: LeaguePlayerRef[],
	teams: LeagueTeamRef[],
) => {
	const lastNameCounts = new Map<string, number>();
	for (const p of players) {
		const key = p.lastName.toLowerCase();
		lastNameCounts.set(key, (lastNameCounts.get(key) ?? 0) + 1);
	}
	const lower = dialogue.toLowerCase();
	const mentioned = players.filter((p) => {
		if (lower.includes(p.name.toLowerCase())) {
			return true;
		}
		return (
			p.lastName.length >= 4 &&
			lastNameCounts.get(p.lastName.toLowerCase()) === 1 &&
			new RegExp(String.raw`\b${escapeRegExp(p.lastName)}\b`).test(dialogue)
		);
	});
	if (mentioned.length === 0) {
		return [];
	}

	const found: { player: string; saidTeam: string; actualTid: number }[] = [];
	for (const sentence of splitSentences(dialogue)) {
		if (TEAM_TALK_SKIP.test(sentence)) {
			continue;
		}
		for (const p of mentioned) {
			const forms = [p.name, p.lastName].map(escapeRegExp).join("|");
			for (const t of teams) {
				if (t.tid === p.tid) {
					continue;
				}
				for (const teamName of t.names) {
					const T = escapeRegExp(teamName);
					const P = `(?:${forms})`;
					const patterns = [
						new RegExp(
							String.raw`\b${P},?\s+(?:of|on|with|for|from|plays for|playing for|is on|is with|who plays for)\s+(?:the\s+)?${T}\b`,
							"i",
						),
						new RegExp(
							String.raw`\b${T}(?:'s|’s|'|’)?\s+${POSITION}${P}\b`,
							"i",
						),
					];
					if (patterns.some((re) => re.test(sentence))) {
						if (!found.some((f) => f.player === p.name)) {
							found.push({
								player: p.name,
								saidTeam: teamName,
								actualTid: p.tid,
							});
						}
					}
				}
			}
		}
	}
	return found;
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

// "Let me check their stats" in a final reply is an empty promise: the character can't do anything after replying.
// Small models say it instead of using a lookup, so the game catches it and does the lookup for them.
const DEFERRAL =
	/\b(?:let me|let's|i'll|i will|i need to|i have to|i'm going to|i want to|give me (?:a )?(?:sec|second|moment|minute|day)|i'll get back)\b[^!.?]{0,40}?\b(?:check|look(?:ing)? (?:up|into|at)|evaluate|compare|pull|review|dig|research|analy[sz]e|run the numbers|get back|find out|see who|see how)\b/i;

export const isDeferral = (dialogue: string) =>
	splitSentences(dialogue).some(
		(s) => !s.trim().endsWith("?") && DEFERRAL.test(s),
	);

// Players the reply offers as free agent signings who are actually on a team. Small models know real-player names and
// assume they're available. Only checked when the talk is about free agency or signing, players on the user's own team
// are fine to mention, and sentences about trades are left alone.
export const findNotFreeAgents = (
	dialogue: string,
	players: LeaguePlayerRef[],
	{ freeAgencyTalk, userTid }: { freeAgencyTalk: boolean; userTid: number },
) => {
	if (
		!freeAgencyTalk &&
		!/\b(?:free agen\w*|sign(?:ing|ed)?)\b/i.test(dialogue)
	) {
		return [];
	}
	const lastNameCounts = new Map<string, number>();
	for (const p of players) {
		const key = p.lastName.toLowerCase();
		lastNameCounts.set(key, (lastNameCounts.get(key) ?? 0) + 1);
	}
	const found: LeaguePlayerRef[] = [];
	for (const sentence of splitSentences(dialogue)) {
		if (/\btrad(?:e|ed|es|ing)\b/i.test(sentence)) {
			continue;
		}
		const lower = sentence.toLowerCase();
		for (const p of players) {
			if (p.tid < 0 || p.tid === userTid || found.includes(p)) {
				continue;
			}
			const named =
				lower.includes(p.name.toLowerCase()) ||
				(p.lastName.length >= 4 &&
					lastNameCounts.get(p.lastName.toLowerCase()) === 1 &&
					new RegExp(String.raw`\b${escapeRegExp(p.lastName)}\b`).test(
						sentence,
					));
			if (named) {
				found.push(p);
			}
		}
	}
	return found;
};

export type RosterPlayerRef = LeaguePlayerRef & {
	ovr: number;
	pot: number;
	age: number;
};

// How much a player is worth keeping: mostly his current rating, with a little credit for young players' upside
export const playerValue = (p: { ovr: number; pot: number; age: number }) =>
	p.ovr + (p.age <= 24 ? Math.max(0, p.pot - p.ovr) * 0.25 : 0);

export const RELEASE_CANDIDATES = 4;

export const weakestPlayers = <
	T extends { ovr: number; pot: number; age: number },
>(
	roster: T[],
	n = RELEASE_CANDIDATES,
) => [...roster].sort((a, b) => playerValue(a) - playerValue(b)).slice(0, n);

// Players the reply says to release, cut or drop who aren't among the weakest on the roster. Small models pick names
// almost at random for "who should we drop", so the game checks the pick against its own ranking.
export const findBadReleases = (
	dialogue: string,
	roster: RosterPlayerRef[],
) => {
	const weakest = new Set(weakestPlayers(roster));
	const found: RosterPlayerRef[] = [];
	for (const sentence of splitSentences(dialogue)) {
		if (
			!/\b(?:drop|dropping|release|releasing|cut|cutting|waive|waiving|let go|letting go|part ways)\b/i.test(
				sentence,
			)
		) {
			continue;
		}
		for (const p of roster) {
			if (weakest.has(p)) {
				continue;
			}
			const named =
				sentence.toLowerCase().includes(p.name.toLowerCase()) ||
				(p.lastName.length >= 4 &&
					new RegExp(String.raw`\b${escapeRegExp(p.lastName)}\b`).test(
						sentence,
					));
			if (named && !found.includes(p)) {
				found.push(p);
			}
		}
	}
	return found;
};

// A rival GM's words have to match the game's trade decision
const SAYS_YES =
	/\b(?:you(?:'ve| have) got (?:a|yourself a) deal|(?:it's|that's) a deal|we have a deal|i(?:'ll| will| can) (?:do|accept|take) (?:that|this|it)|i accept|sounds good, let's do it|let's do it)\b/i;
const SAYS_NO =
	/\b(?:no deal|can't do (?:that|this|it)|cannot do (?:that|this|it)|(?:i'll|i will|have to|must|going to) pass|not (?:going to|gonna) happen|i (?:reject|decline)|not enough|that's a no)\b/i;

export const tradeWordsMismatch = (
	dialogue: string,
	verdict: "accept" | "close" | "bad" | "insulting",
) => {
	if (verdict === "accept") {
		return SAYS_NO.test(dialogue) && !SAYS_YES.test(dialogue)
			? "Your team accepts this deal, but you turned it down."
			: undefined;
	}
	return SAYS_YES.test(dialogue)
		? "Your team does NOT accept this deal as offered, but you agreed to it."
		: undefined;
};
