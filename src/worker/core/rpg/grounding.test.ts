import { assert, describe, test } from "vitest";
import type { RpgStructuredReply } from "../../../common/rpgTypes.ts";
import {
	isDeferral,
	findOffWorldMentions,
	findBadReleases,
	findNotFreeAgents,
	findPromiseSentences,
	findTeamMismatches,
	findUnknownNames,
	findWrongTeamNames,
	groundCommitments,
	isRepetitive,
	weakestPlayers,
} from "./grounding.ts";

const reply = (
	dialogue: string,
	commitments: RpgStructuredReply["commitments"] = [],
): RpgStructuredReply => ({
	dialogue,
	tone: "calm",
	proposedActions: [],
	commitments,
	memoryNotes: [],
});

describe("promise grounding (cases from Josh's laptop test)", () => {
	test("a question is not a promise, even if the model says so", () => {
		const result = groundCommitments({
			playerText:
				"Who is our best player, and should we try to extend his contract?",
			reply: reply("Our best player is Smith. Extending him makes sense.", [
				{
					madeBy: "player",
					description: "Extend the best player's contract",
					dueBy: "unspecified",
				},
			]),
		});
		assert.deepStrictEqual(result, []);
	});

	test("a clear promise is recorded even if the model missed it", () => {
		const result = groundCommitments({
			playerText:
				"I promise I'll get you more scouting budget before the draft.",
			reply: reply("I'll hold you to that.", [
				{
					madeBy: "player",
					description: "Extend the best player's contract",
					dueBy: "unspecified",
				},
			]),
		});
		assert.strictEqual(result.length, 1);
		assert.strictEqual(result[0]!.madeBy, "player");
		assert.include(result[0]!.description, "scouting budget");
		assert.strictEqual(result[0]!.dueBy, "before the draft");
	});

	test("the model's wording is kept when it matches a real promise", () => {
		const result = groundCommitments({
			playerText: "I'll get you more scouting budget.",
			reply: reply("Thanks.", [
				{
					madeBy: "player",
					description: "Increase the scouting budget",
					dueBy: "unspecified",
				},
			]),
		});
		assert.deepStrictEqual(
			result.map((c) => c.description),
			["Increase the scouting budget"],
		);
	});

	test("character promises must appear in what the character said", () => {
		const result = groundCommitments({
			playerText: "What do you think of our bench?",
			reply: reply("I'll put together a list of bench upgrades by Friday.", [
				{ madeBy: "character", description: "List bench upgrades", dueBy: "" },
				{ madeBy: "character", description: "Fire the coach", dueBy: "" },
			]),
		});
		assert.deepStrictEqual(
			result.map((c) => c.description),
			["List bench upgrades"],
		);
	});

	test("non-committal phrases are not promises", () => {
		assert.deepStrictEqual(
			findPromiseSentences(
				"I'll think about it. We'll see how the season goes. Maybe I'll raise the budget.",
			),
			[],
		);
		assert.strictEqual(
			findPromiseSentences("You'll get your extension. Is that okay?").length,
			1,
		);
	});
});

describe("repetition", () => {
	const earlier = [
		"We're 10-5 and sitting third in the East. Our defense has been the story, and Smith is playing like an All-Star.",
	];
	test("flags a reply that restates earlier points", () => {
		assert.isTrue(
			isRepetitive(
				"We're 10-5, third in the East. Smith is playing like an All-Star.",
				earlier,
			).repetitive,
		);
	});
	test("allows a reply with new content", () => {
		assert.isFalse(
			isRepetitive(
				"For the extension, his agent will want four years. I'd cap it at three and keep cap room for free agency.",
				earlier,
			).repetitive,
		);
	});
});

describe("unknown names", () => {
	const known = {
		fullNames: new Set(["marcus webb"]),
		words: new Set(["webb", "boston", "massacre", "denver"]),
	};
	test("flags real-world players that aren't in the league", () => {
		assert.deepStrictEqual(
			findUnknownNames(
				"We should go after LeBron James or Kevin Durant. Marcus Webb is fine.",
				known,
			),
			["LeBron James", "Kevin Durant"],
		);
	});
	test("ignores league names, teams and basketball phrases", () => {
		assert.deepStrictEqual(
			findUnknownNames(
				"Marcus Webb and the Boston Massacre lead the Eastern Conference. Free Agency opens soon, Coach.",
				known,
			),
			[],
		);
	});
});

describe("real NBA team names", () => {
	test("flags real nicknames the league doesn't use", () => {
		assert.deepStrictEqual(
			findWrongTeamNames(
				"He'd fit with the Lakers. The Atlanta Gold Club need him.",
				new Set(["atlanta", "gold", "club"]),
			),
			["Lakers"],
		);
	});
	test("allows a nickname the league really has", () => {
		assert.deepStrictEqual(
			findWrongTeamNames(
				"The Lakers are hot.",
				new Set(["los", "angeles", "lakers"]),
			),
			[],
		);
	});
});

describe("staying inside the league's own world", () => {
	const known = "Boston Massacre, Chicago Whirlwinds, Jaylen Smith, Marcus Lee";

	test("flags real NBA teams, players and the NBA itself", () => {
		assert.deepStrictEqual(
			findOffWorldMentions(
				"We could be the next Warriors. Think Stephen Curry, best shooter in the NBA.",
				known,
			),
			["Warriors", "Stephen Curry", "NBA"],
		);
	});

	test("league names and ordinary words pass", () => {
		assert.deepStrictEqual(
			findOffWorldMentions(
				"The Whirlwinds have the heat on them, and Jaylen Smith is a magic passer. Coach Lee likes the jazz.",
				known,
			),
			[],
		);
	});

	test("real names are fine when the league really has them", () => {
		assert.deepStrictEqual(
			findOffWorldMentions(
				"LeBron James is still our best player on the Lakers.",
				"Los Angeles Lakers, LeBron James",
			),
			[],
		);
	});
});

describe("players on the wrong team (real-player names, shuffled rosters)", () => {
	const players = [
		{ name: "LeBron James", lastName: "James", tid: 1 },
		{ name: "Marcus Lee", lastName: "Lee", tid: 0 },
	];
	const teams = [
		{ tid: 0, names: ["Boston Celtics", "Celtics"] },
		{ tid: 1, names: ["Chicago Bulls", "Bulls"] },
		{ tid: 2, names: ["Los Angeles Lakers", "Lakers"] },
	];

	test("flags a player placed on his real-world team", () => {
		assert.deepStrictEqual(
			findTeamMismatches(
				"Watch out for LeBron James of the Lakers.",
				players,
				teams,
			),
			[{ player: "LeBron James", saidTeam: "Lakers", actualTid: 1 }],
		);
		assert.strictEqual(
			findTeamMismatches("The Lakers' star James is tough.", players, teams)
				.length,
			1,
		);
	});

	test("correct teams, opponents and trade talk pass", () => {
		for (const text of [
			"LeBron James of the Bulls is the best player we face.",
			"James scored 30 against the Lakers last night.",
			"Would the Lakers trade for James?",
			"We could get James from the Bulls.",
		]) {
			assert.deepStrictEqual(
				findTeamMismatches(text, players, teams),
				[],
				text,
			);
		}
	});
});

describe("isDeferral", () => {
	test("catches empty promises to check later", () => {
		assert.isTrue(
			isDeferral(
				"I need to check their stats and how they fit our system. Let me look up their recent performance.",
			),
		);
		assert.isTrue(
			isDeferral("Let's evaluate their stats and see who aligns better."),
		);
	});
	test("leaves real answers alone", () => {
		assert.isFalse(
			isDeferral(
				"Sign Banton. He's a 47 ovr guard asking $1.2M, and we only have three guards.",
			),
		);
		assert.isFalse(isDeferral("Do you want me to compare them?"));
	});
});

describe("deferrals from Josh's free agent chat", () => {
	test("caught", () => {
		for (const text of [
			"Both players have potential. Let's evaluate their stats and see who aligns better with our system.",
			"I need to check their stats and how they fit our system. Let me look up their recent performance.",
			"Both could fit our system. Let's compare their strengths to our needs.",
		]) {
			assert.isTrue(isDeferral(text), text);
		}
	});

	test("real answers and questions back pass", () => {
		for (const text of [
			"Sign Banton. He's 26, ovr 52, asking $2.1M, and we can afford him.",
			"Should I look into their medicals?",
		]) {
			assert.isFalse(isDeferral(text), text);
		}
	});
});

describe("players offered as free agents who are on a team (Josh's free agency chat)", () => {
	const players = [
		{ name: "Dejounte Murray", lastName: "Murray", tid: 4 },
		{ name: "Josh Hart", lastName: "Hart", tid: 7 },
		{ name: "Jalen Brunson", lastName: "Brunson", tid: 7 },
		{ name: "Andrew Wiggins", lastName: "Wiggins", tid: 0 },
		{ name: "Ish Smith", lastName: "Smith", tid: -1 },
	];
	const opts = { freeAgencyTalk: true, userTid: 0 };

	test("flags the players from the chat", () => {
		assert.deepStrictEqual(
			findNotFreeAgents(
				"Check out Dejounte Murray for shooting guard depth, Josh Hart for role-player versatility, and Jalen Brunson for a proven playmaker.",
				players,
				opts,
			).map((p) => p.name),
			["Dejounte Murray", "Josh Hart", "Jalen Brunson"],
		);
	});

	test("real free agents, own players, trade talk and other topics pass", () => {
		for (const text of [
			"Sign Ish Smith, he fits next to Wiggins.",
			"We could trade for Brunson if you want a playmaker.",
		]) {
			assert.deepStrictEqual(findNotFreeAgents(text, players, opts), [], text);
		}
		assert.deepStrictEqual(
			findNotFreeAgents("Brunson torched us last night.", players, {
				freeAgencyTalk: false,
				userTid: 0,
			}),
			[],
		);
	});
});

describe("who to release (Josh's 'who should we drop' chats)", () => {
	const roster = (
		[
			["Jalen Johnson", 68, 70, 26],
			["Aaron Wiggins", 63, 64, 28],
			["Onyeka Okongwu", 62, 63, 27],
			["Dyson Daniels", 58, 62, 24],
			["Corey Kispert", 58, 59, 28],
			["Jock Landale", 56, 56, 32],
			["Nickeil Alexander-Walker", 56, 56, 29],
			["Luguentz Dort", 57, 57, 28],
			["CJ McCollum", 54, 54, 36],
			["Mouhamed Gueye", 51, 52, 25],
			["Dorian Finney-Smith", 49, 49, 34],
			["Keshon Gilbert", 41, 55, 24],
			["Zuby Ejiofor", 41, 55, 23],
			["Kingston Flemings", 41, 62, 20],
			["Jalen Wilson", 40, 41, 27],
			["Henri Veesaar", 40, 54, 23],
			["RayJ Dennis", 39, 42, 26],
			["Asa Newell", 38, 52, 22],
		] as const
	).map(([name, ovr, pot, age]) => ({
		name,
		lastName: name.split(" ").at(-1)!,
		tid: 0,
		ovr,
		pot,
		age,
	}));

	test("the weakest are the ones Josh named", () => {
		assert.sameMembers(
			weakestPlayers(roster).map((p) => p.name),
			["RayJ Dennis", "Jalen Wilson", "Asa Newell", "Henri Veesaar"],
		);
	});

	test("flags Daniels, Gilbert and Ejiofor; RayJ Dennis passes", () => {
		assert.deepStrictEqual(
			findBadReleases(
				"I'd suggest dropping one of our lower-impact guards like Keshon Gilbert or Dyson Daniels to make room.",
				roster,
			).map((p) => p.name),
			["Dyson Daniels", "Keshon Gilbert"],
		);
		assert.deepStrictEqual(
			findBadReleases(
				"I'd suggest releasing one of our older players with low upside, like Zuby Ejiofor or Keshon Gilbert.",
				roster,
			).map((p) => p.name),
			["Keshon Gilbert", "Zuby Ejiofor"],
		);
		assert.deepStrictEqual(
			findBadReleases(
				"Release RayJ Dennis. Daniels stays in the rotation.",
				roster,
			),
			[],
		);
	});
});
