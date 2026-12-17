// Franchise RPG: chooses which game facts go into a prompt. Instead of letting the model fetch data with tool calls
// (unreliable on small local models), the game reads the player's message, works out what it's about (teams, players,
// topics) and pre-loads compact facts from ZenGM. The model can still ask for one round of extra lookups through the
// JSON protocol.

import { PLAYER } from "../../../common/constants.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { dedupeLines, estimateTokens } from "./ai/context.ts";
import type { LookupRequest } from "./ai/protocol.ts";
import type { RpgKnowledge } from "../../../common/rpgTypes.ts";
import { money, runGameStateTool } from "./gameStateApi.ts";
import team from "../team/index.ts";

type Section = { title: string; lines: string[]; priority: number };

const run = async (name: string, input: Record<string, unknown> = {}) => {
	const { ok, result } = await runGameStateTool(name, input);
	return { ok, result: result as any };
};

const statLine = (stats: any) =>
	stats && typeof stats === "object"
		? `${stats.pts}p ${stats.trb}r ${stats.ast}a in ${stats.min}min (${stats.gp}gp)`
		: "no games yet";

const playerLine = (p: any) =>
	`${p.name}, ${p.pos}, age ${p.age}, ovr ${p.ovr}/pot ${p.pot}${p.contract ? `, ${p.contract}` : ""}${p.injury ? `, INJURED (${p.injury})` : ""}, ${statLine(p.stats)}`;

// How the user's team could get this player, so characters don't confuse free agents with players on other teams
export const acquisitionStatus = (tid: number) => {
	const userTid = g.get("userTid");
	if (tid === userTid) {
		return "ON YOUR TEAM";
	}
	if (tid === PLAYER.FREE_AGENT) {
		return "FREE AGENT: can be signed now, no trade needed";
	}
	if (tid < 0) {
		return "DRAFT PROSPECT: can only be drafted";
	}
	const abbrev = g.get("teamInfoCache")[tid]?.abbrev ?? "another team";
	return `ON ${abbrev}: getting him requires a trade`;
};

export const briefingSection = async (): Promise<Section> => {
	const { ok, result: o } = await run("get_league_overview");
	if (!ok) {
		return { title: "Situation", lines: [], priority: 0 };
	}
	return {
		title: "Situation",
		priority: 0,
		lines: [
			`Date: ${o.date}. Your team: ${o.userTeam}${o.standing ? `, ${o.standing}` : ""}.`,
			`Payroll ${o.payroll}, salary cap ${o.salaryCap} (${o.salaryCapType} cap, space ${o.capSpace}), luxury tax line ${o.luxuryTaxLine}, tax bill ${o.luxuryTaxBill}. Trade deadline: ${o.tradeDeadline}.`,
		],
	};
};

// ZenGM's skill tags in words, so the model can say what a player is good at instead of guessing
const SKILL_NAMES: Record<string, string> = {
	"3": "three-point shooter",
	A: "athlete",
	B: "ball handler",
	Di: "interior defender",
	Dp: "perimeter defender",
	Po: "post scorer",
	Ps: "passer",
	R: "rebounder",
	V: "volume scorer",
};
export const skillWords = (skills: string[] | undefined) =>
	(skills ?? []).map((s) => SKILL_NAMES[s] ?? s).join(", ") ||
	"no standout skills";

const rosterSection = async (
	team: string | undefined,
	limit: number,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result } = await run("get_team_roster", team ? { team } : {});
	if (!ok) {
		return undefined;
	}
	const own = result.isUserTeam === true;
	return {
		title: `Roster: ${result.team} (payroll ${result.payroll}), best first${own ? " (your team)" : " (another team: any of these players requires a trade)"}`,
		priority,
		lines: result.players.slice(0, limit).map(playerLine),
	};
};

const playerSection = async (
	pid: number,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result: p } = await run("get_player", { pid });
	if (!ok) {
		return undefined;
	}
	const career = (p.career as any[])
		.slice(-4)
		.map(
			(c) =>
				`${c.season} ${c.team}: ovr ${c.ovr}, ${c.pts}p ${c.trb}r ${c.ast}a`,
		)
		.join("; ");
	return {
		title: `Player: ${p.name}`,
		priority,
		lines: [
			`${playerLine(p)}. Status: ${acquisitionStatus(p.tid)}.`,
			`Skills: ${skillWords(p.skills)}. Drafted: ${p.draft ?? "n/a"}.${p.awards?.length ? ` Awards: ${p.awards.slice(-3).join(", ")}.` : ""}`,
			career ? `Recent seasons: ${career}.` : "",
		].filter(Boolean),
	};
};

const freeAgentsSection = async (
	limit: number,
	priority: number,
): Promise<Section> => {
	// Ones the team can actually sign first: over the cap, the best free agents are usually out of reach
	const { result } = await run("get_free_agents", { limit: 20 });
	const players = [...(result.players ?? [])]
		.sort((a: any, b: any) => Number(b.affordable) - Number(a.affordable))
		.slice(0, limit);
	const lines = players.map(
		(p: any) =>
			`${p.name}, ${p.pos}, age ${p.age}, ovr ${p.ovr}/pot ${p.pot}${p.skills?.length ? `, ${skillWords(p.skills)}` : ""}${p.stats ? `, ${p.stats.pts}p ${p.stats.trb}r ${p.stats.ast}a this season` : ""}, asking ${p.asking ?? "n/a"}, ${p.affordable ? "AFFORDABLE for you" : "NOT affordable for you under the cap"}`,
	);
	return {
		title: `Free agents (unsigned, can be signed now without a trade; ${result.count} total, your cap space ${result.yourCapSpace})`,
		priority,
		lines: lines.length > 0 ? lines : ["No free agents available."],
	};
};

// Best free agents with whether the team can afford them, for checking what a character recommends
export const freeAgentAffordability = async (): Promise<
	{ name: string; asking: string; affordable: boolean }[]
> => {
	const { result } = await run("get_free_agents", { limit: 20 });
	return (result.players ?? []).map((p: any) => ({
		name: String(p.name),
		asking: String(p.asking ?? "n/a"),
		affordable: Boolean(p.affordable),
	}));
};

// Names of the best free agents the team can sign, for correcting a character who names someone else
export const signableFreeAgentNames = async (limit: number) => {
	const { result } = await run("get_free_agents", { limit: 20 });
	return (result.players ?? [])
		.filter((p: any) => p.affordable)
		.slice(0, limit)
		.map((p: any) => `${p.name} (${p.pos}, ovr ${p.ovr}, asking ${p.asking})`);
};

// How much a player is worth keeping: current rating, plus some credit for young players' upside
export const playerValue = (p: { ovr: number; pot: number; age: number }) =>
	p.ovr + (p.age <= 24 ? Math.max(0, p.pot - p.ovr) * 0.5 : 0);

// What the user's team can realistically do, computed by the game, so characters ask for achievable things
export const situationSection = async (
	priority: number,
): Promise<Section | undefined> => {
	const userTid = g.get("userTid");
	const { ok, result } = await run("get_team_roster", {});
	if (!ok) {
		return undefined;
	}
	const players: any[] = result.players ?? [];
	const payroll = await team.getPayroll(userTid);
	const capSpace = g.get("salaryCap") - payroll;
	const capType = g.get("salaryCapType");
	const picks = await idb.cache.draftPicks.indexGetAll(
		"draftPicksByTid",
		userTid,
	);
	const stars = players.filter((p) => p.ovr >= 60).length;
	const youngAssets = players
		.filter((p) => p.age <= 24 && p.pot >= 55)
		.map((p) => p.name);
	const signing =
		capType === "none"
			? "No salary cap: any free agent can be signed."
			: capSpace > 0
				? `Cap space ${money(capSpace)}: free agents asking up to that can be signed.`
				: capType === "soft"
					? `Over the cap by ${money(-capSpace)}: only minimum-contract free agents can be signed. Adding salary otherwise requires trades that send out matching salary.`
					: `At or over the hard cap: no signings that add salary.`;
	const rosterRoom = g.get("maxRosterSize") - players.length;
	// Position depth, so "we need a guard" is computed by the game, not guessed
	const depth = { guards: 0, forwards: 0, centers: 0 };
	for (const p of players) {
		const pos = String(p.pos ?? "");
		if (pos.includes("G")) {
			depth.guards += 1;
		}
		if (pos.includes("F")) {
			depth.forwards += 1;
		}
		if (pos.includes("C")) {
			depth.centers += 1;
		}
	}
	// Who to release for a roster spot is computed, not guessed: the weakest players by value, never the core
	const byValue = [...players].sort((a, b) => playerValue(a) - playerValue(b));
	const releaseLines =
		players.length >= 10
			? [
					`If a roster spot is needed, the players to release are the weakest: ${byValue
						.slice(0, 3)
						.map(
							(p) =>
								`${p.name} (ovr ${p.ovr}/pot ${p.pot}, ${p.contract ?? "no contract"})`,
						)
						.join(
							"; ",
						)}. Each release opens one roster spot but frees no cap space: the team still pays the rest of his contract.`,
					`Core rotation, never release: ${[...players]
						.sort((a, b) => b.ovr - a.ovr)
						.slice(0, 8)
						.map((p) => `${p.name} (${p.ovr})`)
						.join(", ")}.`,
				]
			: [];
	return {
		title: "What your team can realistically do (computed by the game)",
		priority,
		lines: [
			signing,
			`Roster: ${players.length} players, ${rosterRoom > 0 ? `${rosterRoom} open spot${rosterRoom === 1 ? "" : "s"}` : "full (must release or trade someone to add a player)"}.`,
			`Depth by position (dual positions count twice): ${depth.guards} guards, ${depth.forwards} forwards, ${depth.centers} centers.`,
			`Trade assets: ${picks.length} draft picks${youngAssets.length > 0 ? `; young players with upside: ${youngAssets.slice(0, 4).join(", ")}` : "; few young players with upside"}. Players rated 60+ (star level): ${stars}.`,
			...releaseLines,
			"Reality: teams almost never trade a star (ovr 60+) without getting a star, top young talent or several first-round picks back. Most realistic upgrades are role players, affordable free agents and buy-low trades.",
		],
	};
};

const standingsSection = async (priority: number): Promise<Section> => {
	const { result } = await run("get_standings");
	const lines: string[] = [];
	for (const group of result.standings ?? []) {
		const user = group.teams.find((t: any) => t.isUserTeam);
		const top = group.teams
			.slice(0, 8)
			.map((t: any) => `${t.rank}. ${t.abbrev} ${t.record}`)
			.join(", ");
		lines.push(
			`${group.group}: ${top}${user && user.rank > 8 ? ` ... ${user.rank}. ${user.abbrev} ${user.record}` : ""}`,
		);
	}
	return { title: "Standings", priority, lines };
};

const scheduleSection = async (
	team: string | undefined,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result } = await run("get_schedule", {
		...(team ? { team } : {}),
		numUpcoming: 3,
		numRecent: 5,
	});
	if (!ok) {
		return undefined;
	}
	return {
		title: `Schedule: ${result.team}`,
		priority,
		lines: [
			`Next: ${result.upcoming.join("; ") || "none scheduled"}.`,
			`Recent: ${result.recentResults.join("; ") || "no games yet"}.`,
		],
	};
};

const financesSection = async (
	team: string | undefined,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result: f } = await run(
		"get_team_finances",
		team ? { team } : {},
	);
	if (!ok) {
		return undefined;
	}
	const lines = [
		`Season so far: revenue ${f.totalRevenue}, expenses ${f.totalExpenses}, profit ${f.profit}, cash ${f.cash}.`,
		`Revenue: ${Object.entries(f.revenues)
			.map(([k, v]) => `${k} ${v}`)
			.join(", ")}.`,
		`Attendance ${f.avgAttendance ?? "n/a"} of ${f.stadiumCapacity}, ticket ${f.ticketPrice}, hype ${f.hype}, market population ${f.population}.`,
	];
	if (f.ownerMood) {
		lines.push(
			`Owner mood (about -1 unhappy to +1 happy): wins ${f.ownerMood.wins}, playoffs ${f.ownerMood.playoffs}, money ${f.ownerMood.money}.`,
		);
	}
	return { title: `Finances: ${f.team}`, priority, lines };
};

const picksSection = async (
	team: string | undefined,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result } = await run("get_draft_picks", team ? { team } : {});
	if (!ok) {
		return undefined;
	}
	return {
		title: `Draft picks: ${result.team}`,
		priority,
		lines: [result.picks.join("; ") || "none"],
	};
};

const newsSection = async (priority: number): Promise<Section> => {
	const { result } = await run("get_league_news", { limit: 6 });
	return { title: "Recent league news", priority, lines: result.news ?? [] };
};

// ---------------------------------------------------------------------------------------------------------------------
// Working out what a message is about

const TOPICS: { topic: string; pattern: RegExp }[] = [
	{
		topic: "roster",
		pattern:
			/\b(roster|lineup|rotation|starters?|bench|depth|players|guys|squad|team look|best player|weakness|strength|needs?|drop|release|cut|waive|let go|make room|roster spot)\b/i,
	},
	{
		topic: "standings",
		pattern:
			/\b(standings?|playoffs?|seed|conference|rank(ed|ing)?|east|west|contend|tank)/i,
	},
	{
		topic: "finances",
		pattern:
			/\b(money|financ|profit|revenue|budget|owner|cash|attendance|ticket|expens|luxury|tax|payroll|salary|cap)/i,
	},
	{
		topic: "schedule",
		pattern:
			/\b(schedule|next game|upcoming|last game|recent|streak|tonight|week)\b/i,
	},
	{ topic: "picks", pattern: /\b(draft|picks?|lottery|prospects?)\b/i },
	{
		topic: "news",
		pattern: /\b(news|around the league|rumou?rs?|injur|happening|league)\b/i,
	},
	{ topic: "trade", pattern: /\b(trade|deal|acquire|swap|offer)\b/i },
	{
		topic: "freeAgents",
		pattern:
			/\b(free agen\w*|fa|sign(ing)?|unsigned|available|pick up|add depth|depth)\b/i,
	},
];

export const detectTopics = (message: string) =>
	new Set(TOPICS.filter((t) => t.pattern.test(message)).map((t) => t.topic));

const escapeRegex = (s: string) =>
	s.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

export const detectTeams = async (message: string) => {
	const teams = (await idb.cache.teams.getAll()).filter((t) => !t.disabled);
	const found: string[] = [];
	for (const t of teams) {
		if (t.tid === g.get("userTid")) {
			continue;
		}
		const names = [t.abbrev, t.region, t.name, `${t.region} ${t.name}`];
		if (
			names.some(
				(n) =>
					n.length >= 2 &&
					new RegExp(
						String.raw`\b${escapeRegex(n)}\b`,
						n === t.abbrev ? "" : "i",
					).test(message),
			)
		) {
			found.push(t.abbrev);
		}
	}
	return found.slice(0, 2);
};

const STOP_NAMES = new Set([
	"the",
	"and",
	"will",
	"may",
	"can",
	"long",
	"young",
	"king",
	"price",
	"love",
	"white",
	"black",
	"brown",
	"green",
	"hill",
	"rose",
	"west",
	"east",
	"north",
	"south",
	"miles",
	"best",
	"good",
]);

// Players named in the message, by full name or distinctive last name. User's team first when ambiguous.
export const detectPlayers = async (message: string) => {
	const lower = message.toLowerCase();
	const players = (await idb.cache.players.getAll()).filter(
		(p) => p.tid !== PLAYER.RETIRED,
	);
	const userTid = g.get("userTid");
	const byFull: number[] = [];
	const byLast = new Map<string, typeof players>();
	for (const p of players) {
		const full = `${p.firstName} ${p.lastName}`.toLowerCase();
		if (full.trim().length > 3 && lower.includes(full)) {
			byFull.push(p.pid);
			continue;
		}
		const last = p.lastName.toLowerCase();
		if (
			last.length >= 4 &&
			!STOP_NAMES.has(last) &&
			new RegExp(String.raw`\b${escapeRegex(last)}\b`).test(lower)
		) {
			const list = byLast.get(last) ?? [];
			list.push(p);
			byLast.set(last, list);
		}
	}
	const pids = [...byFull];
	for (const list of byLast.values()) {
		const ownTeam = list.filter((p) => p.tid === userTid);
		const pick =
			ownTeam.length === 1
				? ownTeam[0]
				: list.length === 1
					? list[0]
					: undefined;
		if (pick && !pids.includes(pick.pid)) {
			pids.push(pick.pid);
		}
	}
	return pids.slice(0, 3);
};

// ---------------------------------------------------------------------------------------------------------------------

const render = (sections: Section[], maxTokens: number) => {
	sections.sort((a, b) => a.priority - b.priority);
	const output: string[] = [];
	let used = 0;
	for (const section of sections) {
		const lines = dedupeLines(section.lines);
		if (lines.length === 0) {
			continue;
		}
		const header = `## ${section.title}`;
		let cost = estimateTokens(header);
		const kept: string[] = [];
		for (const line of lines) {
			const lineCost = estimateTokens(line) + 1;
			if (used + cost + lineCost > maxTokens) {
				break;
			}
			kept.push(line);
			cost += lineCost;
		}
		if (kept.length > 0) {
			output.push(header, ...kept);
			used += cost;
		}
	}
	return output.join("\n");
};

// What a character is allowed to see (CLAUDE.md rule 7). Staff and ownership see the team's private finances; other
// GMs see their own team as "home" and only public information about the user's team; players see their own situation
// and public information.
export type FactsContext = {
	knowledge: RpgKnowledge;
	// Team abbreviation used when a message says "we" or "our team". Undefined means the user's team.
	homeTeam?: string;
	pid?: number;
	role?: string;
};

const INTERNAL_ONLY_LINE = /^Owner mood/;

const filterSection = (
	section: Section | undefined,
	ctx: FactsContext,
): Section | undefined => {
	if (!section || ctx.knowledge === "internal") {
		return section;
	}
	return {
		...section,
		lines: section.lines.filter((line) => !INTERNAL_ONLY_LINE.test(line)),
	};
};

export const homeTeamFor = (tid: number) =>
	tid === g.get("userTid") ? undefined : g.get("teamInfoCache")[tid]?.abbrev;

// Facts relevant to a player message, within a token budget
export const gatherFacts = async (
	message: string,
	maxTokens: number,
	ctx: FactsContext = { knowledge: "internal" },
	// Recent conversation, so a follow-up like "go ahead" still gets the facts the topic needs
	recentText = "",
) => {
	const topics = detectTopics(`${message}\n${recentText}`);
	const teams = await detectTeams(message);
	const pids = [
		...(await detectPlayers(message)),
		...(await detectPlayers(recentText)),
	]
		.filter((pid, i, all) => all.indexOf(pid) === i)
		.slice(0, 3);
	const home = ctx.homeTeam;

	const sections: (Section | undefined)[] = [await briefingSection()];

	if (ctx.pid !== undefined) {
		sections.push(await playerSection(ctx.pid, 0));
	}
	for (const pid of pids) {
		if (pid !== ctx.pid) {
			sections.push(await playerSection(pid, 1));
		}
	}
	for (const team of teams) {
		sections.push(await rosterSection(team, 8, 2));
	}

	const generic = topics.size === 0 && teams.length === 0 && pids.length === 0;
	if (topics.has("roster") || topics.has("trade") || generic) {
		sections.push(await rosterSection(home, generic ? 6 : 10, 3));
	}
	if (home !== undefined && (topics.has("trade") || generic)) {
		// Other GMs are usually talking about a deal with the user's team
		sections.push(await rosterSection(undefined, 8, 3));
	}
	if (
		ctx.knowledge === "internal" &&
		(topics.has("freeAgents") ||
			topics.has("roster") ||
			topics.has("trade") ||
			generic)
	) {
		sections.push(await situationSection(2));
	}
	if (topics.has("freeAgents") || topics.has("roster") || topics.has("trade")) {
		sections.push(
			await freeAgentsSection(
				topics.has("freeAgents") ? 8 : 4,
				topics.has("freeAgents") ? 2 : 5,
			),
		);
	}
	if (topics.has("standings")) {
		sections.push(await standingsSection(4));
	}
	if (topics.has("schedule") || generic) {
		sections.push(await scheduleSection(home, 5));
	}
	if (
		ctx.knowledge !== "player" &&
		(topics.has("finances") || ctx.role === "owner")
	) {
		sections.push(await financesSection(home, ctx.role === "owner" ? 2 : 4));
	}
	if (topics.has("picks") || topics.has("trade")) {
		sections.push(await picksSection(home, 6));
		for (const team of teams) {
			sections.push(await picksSection(team, 6));
		}
		if (home !== undefined) {
			sections.push(await picksSection(undefined, 6));
		}
	}
	if (topics.has("news")) {
		sections.push(await newsSection(7));
	}

	return render(
		sections
			.map((s) => filterSection(s, ctx))
			.filter((s): s is Section => s !== undefined),
		maxTokens,
	);
};

// Answer the model's lookup requests (one round), validating every subject against real teams and players
export const answerLookups = async (
	lookups: LookupRequest[],
	maxTokens: number,
	ctx: FactsContext = { knowledge: "internal" },
) => {
	const sections: Section[] = [];
	const errors: string[] = [];
	for (const lookup of lookups) {
		const subject = lookup.subject || undefined;
		let section: Section | undefined;
		if (lookup.type === "finances" && ctx.knowledge === "player") {
			errors.push("You don't have access to team finances.");
			continue;
		}
		if (lookup.type === "player") {
			const pids = subject ? await detectPlayers(subject) : [];
			if (pids.length === 0) {
				errors.push(
					`No current player matches "${lookup.subject}". Do not invent one.`,
				);
				continue;
			}
			section = await playerSection(pids[0]!, 1);
		} else if (lookup.type === "freeagents") {
			section = await freeAgentsSection(10, 1);
		} else if (lookup.type === "standings") {
			section = await standingsSection(2);
		} else if (lookup.type === "news") {
			section = await newsSection(3);
		} else {
			const fn = {
				roster: (team?: string) => rosterSection(team, 10, 1),
				schedule: (team?: string) => scheduleSection(team, 2),
				finances: (team?: string) => financesSection(team, 2),
				picks: (team?: string) => picksSection(team, 2),
			}[lookup.type];
			const team =
				subject && !/^(us|our team|my team|we|mine|own)$/i.test(subject)
					? subject
					: ctx.homeTeam;
			section = await fn(team);
			if (!section) {
				errors.push(`No team matches "${lookup.subject}".`);
				continue;
			}
		}
		section = filterSection(section, ctx);
		if (section) {
			sections.push(section);
		}
	}
	const text = render(sections, maxTokens);
	return [text, ...errors].filter(Boolean).join("\n");
};
