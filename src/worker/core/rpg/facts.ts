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
import { runGameStateTool } from "./gameStateApi.ts";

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

const rosterSection = async (
	team: string | undefined,
	limit: number,
	priority: number,
): Promise<Section | undefined> => {
	const { ok, result } = await run("get_team_roster", team ? { team } : {});
	if (!ok) {
		return undefined;
	}
	return {
		title: `Roster: ${result.team} (payroll ${result.payroll}), best first`,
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
			`${playerLine(p)}. Team: ${p.team}.`,
			`Skills: ${(p.skills ?? []).join(", ") || "none"}. Drafted: ${p.draft ?? "n/a"}.${p.awards?.length ? ` Awards: ${p.awards.slice(-3).join(", ")}.` : ""}`,
			career ? `Recent seasons: ${career}.` : "",
		].filter(Boolean),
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
			/\b(roster|lineup|rotation|starters?|bench|depth|players|guys|squad|team look|best player|weakness|strength|needs?)\b/i,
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
) => {
	const topics = detectTopics(message);
	const teams = await detectTeams(message);
	const pids = await detectPlayers(message);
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
