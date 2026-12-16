// Franchise RPG: read-only game-state API (spec section 26).
//
// These functions are the only way the language model learns about the basketball world. They read ZenGM's
// authoritative state and return compact, user-visible information (ratings are fuzzed exactly like the normal UI
// shows them, so characters don't know more than the player could). Nothing here changes game state.

import { PHASE, PHASE_TEXT, PLAYER } from "../../../common/constants.ts";
import type { Player } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { getProcessedGames } from "../../util/getProcessedGames.ts";
import {
	ORDER_TEAMS_SEASON_ATTRS,
	ORDER_TEAMS_STATS,
	orderTeams,
} from "../../util/orderTeams.ts";
import finances from "../finances/index.ts";
import player from "../player/index.ts";
import season from "../season/index.ts";
import team from "../team/index.ts";
import { isTradeDeadline } from "../../../common/specialGames.ts";
import type { RpgGameDate } from "../../../common/rpgTypes.ts";

// Description of a read-only lookup. The input_schema follows JSON Schema.
export type RpgToolDefinition = {
	name: string;
	description: string;
	input_schema: {
		type: "object";
		properties: Record<string, unknown>;
		required: string[];
	};
};

// Amounts in ZenGM are thousands of dollars
export const money = (thousands: number | undefined) => {
	if (thousands === undefined || !Number.isFinite(thousands)) {
		return "n/a";
	}
	const millions = thousands / 1000;
	return `$${millions.toFixed(Math.abs(millions) >= 100 ? 0 : 1)}M`;
};

const round = (x: unknown, digits = 1) =>
	typeof x === "number" && Number.isFinite(x)
		? Math.round(x * 10 ** digits) / 10 ** digits
		: x;

export const getGameDate = async (): Promise<RpgGameDate> => {
	const phase = g.get("phase");
	const ts = await idb.cache.teamSeasons.indexGet("teamSeasonsBySeasonTid", [
		g.get("season"),
		g.get("userTid"),
	]);
	return {
		season: g.get("season"),
		phase,
		phaseText: PHASE_TEXT[phase],
		userTeamGamesPlayed: ts ? ts.won + ts.lost + ts.tied + ts.otl : 0,
	};
};

export const formatGameDate = (date: RpgGameDate) => {
	let text = `${date.season} ${date.phaseText}`;
	if (date.phase === PHASE.REGULAR_SEASON || date.phase === PHASE.PLAYOFFS) {
		text += `, after ${date.userTeamGamesPlayed} games`;
	}
	return text;
};

class ToolInputError extends Error {}

const getTeams = async () =>
	(await idb.cache.teams.getAll()).filter((t) => !t.disabled);

// Accepts an abbreviation, region, name or "region name". Defaults to the user's team.
const resolveTid = async (teamInput: unknown) => {
	if (teamInput === undefined || teamInput === null || teamInput === "") {
		return g.get("userTid");
	}
	if (typeof teamInput !== "string") {
		throw new ToolInputError("team must be a string");
	}
	const query = teamInput.trim().toLowerCase();
	const teams = await getTeams();
	const match =
		teams.find((t) => t.abbrev.toLowerCase() === query) ??
		teams.find((t) => `${t.region} ${t.name}`.toLowerCase() === query) ??
		teams.find(
			(t) => t.region.toLowerCase() === query || t.name.toLowerCase() === query,
		) ??
		teams.find((t) => `${t.region} ${t.name}`.toLowerCase().includes(query));
	if (!match) {
		throw new ToolInputError(
			`No team matches "${teamInput}". Valid abbreviations: ${teams.map((t) => t.abbrev).join(", ")}`,
		);
	}
	return match.tid;
};

const teamLabel = async (tid: number) => {
	const t = await idb.cache.teams.get(tid);
	return t ? `${t.region} ${t.name} (${t.abbrev})` : `Team ${tid}`;
};

const PLAYER_ATTRS = [
	"pid",
	"name",
	"age",
	"tid",
	"injury",
	"contract",
	"draft",
	"awards",
	"jerseyNumber",
] as const;
const PLAYER_RATINGS = ["ovr", "pot", "pos", "skills"] as const;
const PLAYER_STATS = [
	"gp",
	"gs",
	"min",
	"pts",
	"trb",
	"ast",
	"stl",
	"blk",
	"tov",
	"fgp",
	"tpp",
	"ftp",
	"per",
	"ws",
] as const;

const summarizePlayer = (p: any) => {
	const s = p.stats ?? {};
	return {
		pid: p.pid,
		name: p.name,
		age: p.age,
		pos: p.ratings?.pos,
		ovr: p.ratings?.ovr,
		pot: p.ratings?.pot,
		skills: p.ratings?.skills,
		// Formatted contracts are already in millions of dollars
		contract: p.contract
			? p.contract.remainingSeasons
				? p.contract.remainingSeasons
						.map((r: any) => `${r.season}: $${r.amount.toFixed(1)}M`)
						.join(", ")
				: `$${p.contract.amount.toFixed(1)}M/yr through ${p.contract.exp}`
			: undefined,
		injury:
			p.injury && p.injury.gamesRemaining > 0
				? `${p.injury.type}, out ${p.injury.gamesRemaining} more games`
				: undefined,
		stats:
			s.gp > 0
				? {
						gp: s.gp,
						min: round(s.min),
						pts: round(s.pts),
						trb: round(s.trb),
						ast: round(s.ast),
						stl: round(s.stl),
						blk: round(s.blk),
						"fg%": round(s.fgp),
						"3p%": round(s.tpp),
						per: round(s.per),
					}
				: "no games this season",
	};
};

// Whether the user's team could sign a player asking this much (thousands of dollars), following ZenGM's cap rules:
// with a soft cap, a team over the cap can still sign minimum contracts
export const canAffordSigning = (amount: number, capSpace: number) => {
	const capType = g.get("salaryCapType");
	if (capType === "none") {
		return true;
	}
	if (amount <= capSpace) {
		return true;
	}
	return capType === "soft" && amount <= g.get("minContract");
};

const formatPlayers = (players: Player[], tid?: number) =>
	player.formatAll(players, {
		attrs: PLAYER_ATTRS,
		ratings: PLAYER_RATINGS,
		stats: PLAYER_STATS,
		season: g.get("season"),
		tid,
		showNoStats: true,
		showRookies: true,
		fuzz: true,
	});

const getStandingsRows = async () => {
	const teams = await team.getFormattedAll({
		attrs: ["tid", "abbrev", "region", "name"],
		seasonAttrs: [...ORDER_TEAMS_SEASON_ATTRS, "streak", "lastTen"],
		stats: ORDER_TEAMS_STATS,
		season: g.get("season"),
		showNoStats: true,
	});
	const playoffsByConf = await season.getPlayoffsByConf(g.get("season"));
	const confs = g.get("confs", "current");
	const groups = playoffsByConf
		? confs.map((conf) => ({
				name: conf.name,
				teams: teams.filter((t) => t.seasonAttrs.cid === conf.cid),
			}))
		: [{ name: "League", teams }];

	const output = [];
	for (const group of groups) {
		const ordered = await orderTeams(group.teams, teams);
		output.push({
			group: group.name,
			teams: ordered.map((t, i) => ({
				rank: i + 1,
				team: `${t.region} ${t.name}`,
				abbrev: t.abbrev,
				record: `${t.seasonAttrs.won}-${t.seasonAttrs.lost}`,
				streak: t.seasonAttrs.streak,
				isUserTeam: t.tid === g.get("userTid"),
			})),
		});
	}
	return output;
};

type ToolHandler = (input: Record<string, unknown>) => Promise<unknown>;

type ToolDefinition = {
	tool: RpgToolDefinition;
	handler: ToolHandler;
};

const teamProperty = {
	type: "string",
	description:
		"Team abbreviation, city or name, like 'BOS' or 'Boston'. Omit for the user's own team.",
} as const;

const tools: ToolDefinition[] = [
	{
		tool: {
			name: "get_league_overview",
			description:
				"Current date, season phase, the user's team record and standing, payroll versus the salary cap and luxury tax, and key league rules. Call this first when you need general context.",
			input_schema: { type: "object", properties: {}, required: [] },
		},
		handler: async () => {
			const userTid = g.get("userTid");
			const payroll = await team.getPayroll(userTid);
			const standings = await getStandingsRows();
			let standing;
			for (const group of standings) {
				const row = group.teams.find((t) => t.isUserTeam);
				if (row) {
					standing = `${row.record}, #${row.rank} in ${group.group}`;
				}
			}
			let tradeDeadline: string;
			if (g.get("phase") !== PHASE.REGULAR_SEASON) {
				tradeDeadline = "only relevant during the regular season";
			} else if (g.get("tradeDeadline") >= 1) {
				tradeDeadline = "no trade deadline in this league";
			} else {
				const schedule = await season.getSchedule();
				tradeDeadline = schedule.some((game) =>
					isTradeDeadline(game.homeTid, game.awayTid),
				)
					? "not yet passed"
					: "passed, no trades until after the playoffs";
			}
			return {
				date: formatGameDate(await getGameDate()),
				userTeam: await teamLabel(userTid),
				standing,
				payroll: money(payroll),
				salaryCap: money(g.get("salaryCap")),
				capSpace: money(g.get("salaryCap") - payroll),
				luxuryTaxLine: money(g.get("luxuryPayroll")),
				luxuryTaxBill: money(finances.getLuxuryTaxAmount(payroll)),
				minimumPayroll: money(g.get("minPayroll")),
				minContract: money(g.get("minContract")),
				maxContract: money(g.get("maxContract")),
				salaryCapType: g.get("salaryCapType"),
				numGamesPerSeason: g.get("numGames"),
				maxRosterSize: g.get("maxRosterSize"),
				tradeDeadline,
			};
		},
	},
	{
		tool: {
			name: "get_team_roster",
			description:
				"A team's current roster: age, position, overall and potential ratings as scouted (not exact), contract, injury and this season's per-game stats.",
			input_schema: {
				type: "object",
				properties: { team: teamProperty },
				required: [],
			},
		},
		handler: async (input) => {
			const tid = await resolveTid(input.team);
			const players = await idb.cache.players.indexGetAll("playersByTid", tid);
			const formatted = await formatPlayers(players, tid);
			formatted.sort((a: any, b: any) => b.ratings.ovr - a.ratings.ovr);
			return {
				team: await teamLabel(tid),
				tid,
				isUserTeam: tid === g.get("userTid"),
				payroll: money(await team.getPayroll(tid)),
				players: formatted.map(summarizePlayer),
			};
		},
	},
	{
		tool: {
			name: "get_free_agents",
			description:
				"Best available free agents (unsigned players any team can sign without a trade), with asking contracts.",
			input_schema: {
				type: "object",
				properties: { limit: { type: "integer" } },
				required: [],
			},
		},
		handler: async (input) => {
			const limit =
				typeof input.limit === "number"
					? Math.max(1, Math.min(20, Math.round(input.limit)))
					: 10;
			const players = await idb.cache.players.indexGetAll(
				"playersByTid",
				PLAYER.FREE_AGENT,
			);
			const formatted = await formatPlayers(players);
			formatted.sort((a: any, b: any) => b.ratings.ovr - a.ratings.ovr);
			const userTid = g.get("userTid");
			const payroll = await team.getPayroll(userTid);
			const capSpace = g.get("salaryCap") - payroll;
			return {
				count: players.length,
				yourCapSpace: money(capSpace),
				players: formatted.slice(0, limit).map((p: any) => ({
					...summarizePlayer(p),
					// For free agents ZenGM's contract is what they're asking for
					asking: summarizePlayer(p).contract,
					contract: undefined,
					// Same rule ZenGM applies when signing (contract amounts here are in millions)
					affordable: canAffordSigning(
						(p.contract?.amount ?? 0) * 1000,
						capSpace,
					),
				})),
			};
		},
	},
	{
		tool: {
			name: "get_standings",
			description: "Current league standings, grouped by conference.",
			input_schema: { type: "object", properties: {}, required: [] },
		},
		handler: async () => ({
			season: g.get("season"),
			standings: await getStandingsRows(),
		}),
	},
	{
		tool: {
			name: "find_players",
			description:
				"Search players by name across all teams, free agents and draft prospects. Returns matching players with team and pid.",
			input_schema: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Full or partial player name",
					},
				},
				required: ["name"],
			},
		},
		handler: async (input) => {
			if (typeof input.name !== "string" || input.name.trim().length < 2) {
				throw new ToolInputError("name must be at least 2 characters");
			}
			const query = input.name.trim().toLowerCase();
			const players = await idb.cache.players.getAll();
			const matches = players
				.filter(
					(p) =>
						p.tid !== PLAYER.RETIRED &&
						`${p.firstName} ${p.lastName}`.toLowerCase().includes(query),
				)
				.slice(0, 15);
			const formatted = await formatPlayers(matches);
			return {
				matches: await Promise.all(
					formatted.map(async (p: any) => ({
						pid: p.pid,
						name: p.name,
						age: p.age,
						pos: p.ratings.pos,
						ovr: p.ratings.ovr,
						team:
							p.tid >= 0
								? await teamLabel(p.tid)
								: p.tid === PLAYER.FREE_AGENT
									? "Free agent"
									: p.tid === PLAYER.UNDRAFTED
										? "Draft prospect"
										: "Not on a team",
					})),
				),
			};
		},
	},
	{
		tool: {
			name: "get_player",
			description:
				"Detailed profile of one player by pid: scouted ratings, contract, injury, draft info, this season's stats and career history by season.",
			input_schema: {
				type: "object",
				properties: {
					pid: { type: "integer", description: "Player ID from another tool" },
				},
				required: ["pid"],
			},
		},
		handler: async (input) => {
			const pid = input.pid;
			if (typeof pid !== "number" || !Number.isInteger(pid)) {
				throw new ToolInputError("pid must be an integer");
			}
			const p = await idb.cache.players.get(pid);
			if (!p) {
				throw new ToolInputError(`No active player with pid ${pid}`);
			}
			const [formatted] = await formatPlayers([p]);
			const [career] = await player.formatAll([p], {
				attrs: ["pid"],
				ratings: ["season", "ovr", "pot"],
				stats: ["season", "tid", "gp", "min", "pts", "trb", "ast", "per"],
				showNoStats: true,
				showRookies: true,
				fuzz: true,
			});
			const ratingsBySeason = new Map<number, any>(
				(career as any).ratings.map((r: any) => [r.season, r]),
			);
			return {
				...summarizePlayer(formatted),
				tid: p.tid,
				team:
					p.tid >= 0
						? await teamLabel(p.tid)
						: p.tid === PLAYER.FREE_AGENT
							? "Free agent"
							: "Draft prospect",
				born: `${p.born.year}, ${p.born.loc}`,
				college: p.college || undefined,
				draft:
					p.draft.year <= g.get("season") && p.draft.round > 0
						? `${p.draft.year} round ${p.draft.round} pick ${p.draft.pick}`
						: p.draft.round > 0
							? undefined
							: "undrafted",
				awards: (formatted as any).awards?.map(
					(a: any) => `${a.season} ${a.type}`,
				),
				career: ((career as any).stats as any[])
					.filter((row) => !row.playoffs)
					.map((row) => ({
						season: row.season,
						team: g.get("teamInfoCache")[row.tid]?.abbrev ?? row.tid,
						ovr: ratingsBySeason.get(row.season)?.ovr,
						gp: row.gp,
						pts: round(row.pts),
						trb: round(row.trb),
						ast: round(row.ast),
						per: round(row.per),
					})),
			};
		},
	},
	{
		tool: {
			name: "get_schedule",
			description:
				"A team's upcoming games and most recent results this season.",
			input_schema: {
				type: "object",
				properties: {
					team: teamProperty,
					numUpcoming: {
						type: "integer",
						description: "How many upcoming games, default 5",
					},
					numRecent: {
						type: "integer",
						description: "How many recent results, default 5",
					},
				},
				required: [],
			},
		},
		handler: async (input) => {
			const tid = await resolveTid(input.team);
			const numUpcoming =
				typeof input.numUpcoming === "number"
					? Math.min(Math.max(input.numUpcoming, 0), 20)
					: 5;
			const numRecent =
				typeof input.numRecent === "number"
					? Math.min(Math.max(input.numRecent, 0), 20)
					: 5;
			const schedule = await season.getSchedule();
			const upcoming = [];
			for (const game of schedule) {
				if (upcoming.length >= numUpcoming) {
					break;
				}
				if (game.homeTid === tid || game.awayTid === tid) {
					const home = game.homeTid === tid;
					const opp = home ? game.awayTid : game.homeTid;
					if (opp < 0) {
						continue;
					}
					upcoming.push(`${home ? "vs" : "at"} ${await teamLabel(opp)}`);
				}
			}
			const games = await getProcessedGames({ tid, season: g.get("season") });
			const recent = [];
			for (const game of games.slice(0, numRecent)) {
				const won = game.won.tid === tid;
				const opp = won ? game.lost.tid : game.won.tid;
				const ours = won ? game.won.pts : game.lost.pts;
				const theirs = won ? game.lost.pts : game.won.pts;
				const home = game.teams[0].tid === tid;
				recent.push(
					`${won ? "W" : "L"} ${ours}-${theirs} ${home ? "vs" : "at"} ${await teamLabel(opp)}${game.playoffs ? " (playoffs)" : ""}`,
				);
			}
			return { team: await teamLabel(tid), upcoming, recentResults: recent };
		},
	},
	{
		tool: {
			name: "get_team_finances",
			description:
				"A team's finances this season so far: revenue and expense breakdown, profit, cash, attendance, hype, population, and the owner's mood if it is the user's team. Amounts in millions of dollars.",
			input_schema: {
				type: "object",
				properties: { team: teamProperty },
				required: [],
			},
		},
		handler: async (input) => {
			const tid = await resolveTid(input.team);
			const ts = await idb.cache.teamSeasons.indexGet(
				"teamSeasonsBySeasonTid",
				[g.get("season"), tid],
			);
			if (!ts) {
				throw new ToolInputError("No finances for this team this season");
			}
			const sum = (obj: Record<string, number>) =>
				Object.values(obj).reduce((a, b) => a + b, 0);
			const t = await idb.cache.teams.get(tid);
			const revenues = Object.fromEntries(
				Object.entries(ts.revenues).map(([k, v]) => [k, money(v)]),
			);
			const expenses = Object.fromEntries(
				Object.entries(ts.expenses).map(([k, v]) => [k, money(v)]),
			);
			const gpHome = ts.gpHome;
			return {
				team: await teamLabel(tid),
				revenues,
				expenses,
				totalRevenue: money(sum(ts.revenues)),
				totalExpenses: money(sum(ts.expenses)),
				profit: money(sum(ts.revenues) - sum(ts.expenses)),
				cash: money(ts.cash),
				avgAttendance: gpHome > 0 ? Math.round(ts.att / gpHome) : undefined,
				stadiumCapacity: ts.stadiumCapacity,
				ticketPrice: t ? `$${t.budget.ticketPrice.toFixed(2)}` : undefined,
				hype: round(ts.hype, 2),
				population: `${round(ts.pop, 1)}M`,
				payroll: money(await team.getPayroll(tid)),
				ownerMood:
					tid === g.get("userTid") && ts.ownerMood
						? {
								wins: round(ts.ownerMood.wins, 2),
								playoffs: round(ts.ownerMood.playoffs, 2),
								money: round(ts.ownerMood.money, 2),
								note: "Each component roughly -1 (unhappy) to +1 (happy). The owner fires the GM if the total is very negative after the first few seasons.",
							}
						: undefined,
			};
		},
	},
	{
		tool: {
			name: "get_draft_picks",
			description: "Draft picks a team currently owns.",
			input_schema: {
				type: "object",
				properties: { team: teamProperty },
				required: [],
			},
		},
		handler: async (input) => {
			const tid = await resolveTid(input.team);
			const picks = await idb.cache.draftPicks.indexGetAll(
				"draftPicksByTid",
				tid,
			);
			picks.sort((a, b) => {
				const sa = typeof a.season === "number" ? a.season : 0;
				const sb = typeof b.season === "number" ? b.season : 0;
				return sa - sb || a.round - b.round;
			});
			return {
				team: await teamLabel(tid),
				picks: await Promise.all(
					picks.map(
						async (dp) =>
							`${dp.season} round ${dp.round}${dp.pick > 0 ? ` pick ${dp.pick}` : ""}${dp.originalTid !== tid ? ` (from ${await teamLabel(dp.originalTid)})` : ""}`,
					),
				),
			};
		},
	},
	{
		tool: {
			name: "get_league_news",
			description:
				"Recent league transactions and news this season: trades, signings, releases, injuries, awards and similar.",
			input_schema: {
				type: "object",
				properties: {
					limit: {
						type: "integer",
						description: "How many items, default 15",
					},
				},
				required: [],
			},
		},
		handler: async (input) => {
			const limit =
				typeof input.limit === "number"
					? Math.min(Math.max(input.limit, 1), 50)
					: 15;
			const events = await idb.merged.events.getAll({
				season: g.get("season"),
			});
			const stripHtml = (text: string) =>
				text
					.replace(/<[^>]*>/g, "")
					.replace(/\s+/g, " ")
					.trim();
			return {
				news: events
					.filter((e) => typeof e.text === "string")
					.slice(-limit)
					.reverse()
					.map((e) => `[${e.type}] ${stripHtml(e.text as string)}`),
			};
		},
	},
];

export const gameStateTools = tools.map((t) => t.tool);

export const runGameStateTool = async (
	name: string,
	input: unknown,
): Promise<{ ok: boolean; result: unknown }> => {
	const def = tools.find((t) => t.tool.name === name);
	if (!def) {
		return { ok: false, result: { error: `Unknown tool ${name}` } };
	}
	try {
		const result = await def.handler(
			input !== null && typeof input === "object"
				? (input as Record<string, unknown>)
				: {},
		);
		return { ok: true, result };
	} catch (error) {
		if (error instanceof ToolInputError) {
			return { ok: false, result: { error: error.message } };
		}
		console.error(error);
		return {
			ok: false,
			result: {
				error: `Internal error: ${error instanceof Error ? error.message : String(error)}`,
			},
		};
	}
};
