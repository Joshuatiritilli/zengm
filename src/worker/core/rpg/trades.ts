// Phase 3: trade negotiations with other teams' GMs.
//
// ZenGM's trade engine is the source of truth: `trade.summary` for salary cap legality, `ValueChangeCalculator` for
// how the other team values the deal (its "dv"), `makeItWork` for counteroffers and `processTrade` to execute. The
// relationship with the other GM can nudge the valuation a little (capped), never more. Characters only voice the
// verdict computed here, and nothing is executed without the player's explicit approval in the UI.

import { PHASE } from "../../../common/constants.ts";
import type { TradeTeams } from "../../../common/types.ts";
import type {
	RpgCharacter,
	RpgNegotiation,
	RpgTradeAsset,
	RpgTradeEvaluation,
	RpgTradeOffer,
	RpgTradeVerdict,
} from "../../../common/rpgTypes.ts";
import { getTradeBlockedReason } from "../../../common/transactionPhases.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import player from "../player/index.ts";
import team from "../team/index.ts";
import trade from "../trade/index.ts";
import { ValueChangeCalculator } from "../team/ValueChangeCalculator.ts";
import { getContractSummary } from "../contract/index.ts";
import { getRpgDb } from "./db.ts";
import { getGameDate } from "./gameStateApi.ts";
import { getRelationship, recordRelationshipEvent } from "./relationships.ts";

// The most a relationship can move ZenGM's valuation. ZenGM calls dv > -2 "close", so this can tip a close deal but
// never turn a bad one into a yes.
export const MAX_RELATIONSHIP_MODIFIER = 0.75;

export const relationshipModifier = (rel: {
	trust: number;
	rapport: number;
	respect: number;
}) => {
	const score = (rel.trust + rel.rapport + rel.respect) / 3; // -100..100
	const raw = (score / 100) * 1.5;
	return (
		Math.round(
			Math.max(
				-MAX_RELATIONSHIP_MODIFIER,
				Math.min(MAX_RELATIONSHIP_MODIFIER, raw),
			) * 100,
		) / 100
	);
};

// Same thresholds as ZenGM's own trade screen messages
export const verdictFor = (dv: number): RpgTradeVerdict =>
	dv > 0 ? "accept" : dv > -2 ? "close" : dv > -5 ? "bad" : "insulting";

export const VERDICT_TEXT: Record<RpgTradeVerdict, string> = {
	accept: "ACCEPT: this deal works for the team.",
	close:
		"REJECT, but it's close: a small addition from the GM could get it done.",
	bad: "REJECT: not a good deal for the team. It would take a lot more.",
	insulting: "REJECT FIRMLY: the offer is far off, close to insulting.",
};

export const toTradeTeams = (offer: RpgTradeOffer): TradeTeams => [
	{
		tid: g.get("userTid"),
		pids: [...offer.give.pids],
		dpids: [...offer.give.dpids],
		pidsExcluded: [],
		dpidsExcluded: [],
	},
	{
		tid: offer.tid,
		pids: [...offer.get.pids],
		dpids: [...offer.get.dpids],
		pidsExcluded: [],
		dpidsExcluded: [],
	},
];

const fromTradeTeams = (teams: TradeTeams): RpgTradeOffer => ({
	tid: teams[1].tid,
	give: { pids: [...teams[0].pids], dpids: [...teams[0].dpids] },
	get: { pids: [...teams[1].pids], dpids: [...teams[1].dpids] },
});

const money = (amount: number) => `$${(amount / 1000).toFixed(1)}M`;

// Everything a team could put in a deal, labeled for the trade card and for the GM's prompt
export const getTradeAssets = async (tid: number): Promise<RpgTradeAsset[]> => {
	const players = await idb.cache.players.indexGetAll("playersByTid", tid);
	const formatted = await player.formatAll(players, {
		attrs: ["pid", "name", "age", "valueFuzz"],
		ratings: ["ovr", "pos"],
		season: g.get("season"),
		fuzz: true,
		showNoStats: true,
		showRookies: true,
	});
	const byPid = new Map(players.map((p) => [p.pid, p]));
	const assets: RpgTradeAsset[] = formatted
		.sort((a: any, b: any) => b.valueFuzz - a.valueFuzz)
		.map((p: any) => {
			const raw = byPid.get(p.pid)!;
			const contract = getContractSummary(raw);
			const untradable = trade.isUntradable(raw);
			return {
				kind: "player" as const,
				id: p.pid,
				label: `${p.name}, ${p.ratings.pos}, ${p.age}, ovr ${p.ratings.ovr}${contract ? `, ${money(contract.amount)} thru ${contract.exp}` : ""}`,
				untradable: untradable.untradable
					? untradable.untradableMsg
					: undefined,
			};
		});
	const picks = await idb.cache.draftPicks.indexGetAll("draftPicksByTid", tid);
	picks.sort((a, b) =>
		a.season === b.season
			? a.round - b.round
			: String(a.season).localeCompare(String(b.season)),
	);
	for (const dp of picks) {
		assets.push({
			kind: "pick",
			id: dp.dpid,
			// pickDesc can include a link to the original team; plain text only
			label: (await helpers.pickDesc(dp, "short")).replace(/<[^>]*>/g, ""),
		});
	}
	return assets;
};

const validate = async (offer: RpgTradeOffer) => {
	const errors: string[] = [];
	const userTid = g.get("userTid");
	const blocked = getTradeBlockedReason({
		challengeNoTrades: g.get("challengeNoTrades"),
		gameOver: g.get("gameOver"),
		otherTeamsWantToHire: g.get("otherTeamsWantToHire"),
		phase: g.get("phase"),
		spectator: g.get("spectator"),
	});
	if (blocked) {
		errors.push(
			blocked === "phase" && g.get("phase") === PHASE.AFTER_TRADE_DEADLINE
				? "Trades aren't allowed after the trade deadline."
				: "Trades aren't allowed right now.",
		);
	}
	const t = await idb.cache.teams.get(offer.tid);
	if (!t || t.disabled || offer.tid === userTid) {
		errors.push("That team can't trade with you.");
	}
	const sides = [
		[userTid, offer.give],
		[offer.tid, offer.get],
	] as const;
	for (const [tid, side] of sides) {
		for (const pid of side.pids) {
			const p = await idb.cache.players.get(pid);
			if (!p || p.tid !== tid) {
				errors.push(`Player ${pid} isn't on that team.`);
				continue;
			}
			const u = trade.isUntradable(p);
			if (u.untradable) {
				errors.push(`${p.firstName} ${p.lastName}: ${u.untradableMsg}.`);
			}
		}
		for (const dpid of side.dpids) {
			const dp = await idb.cache.draftPicks.get(dpid);
			if (!dp || dp.tid !== tid) {
				errors.push(`Draft pick ${dpid} isn't owned by that team.`);
			}
		}
	}
	if (
		offer.give.pids.length +
			offer.give.dpids.length +
			offer.get.pids.length +
			offer.get.dpids.length ===
		0
	) {
		errors.push("The offer is empty.");
	}
	return errors;
};

const rosterNoteFor = async (offer: RpgTradeOffer) => {
	const userTid = g.get("userTid");
	const count = (await idb.cache.players.indexGetAll("playersByTid", userTid))
		.length;
	const after = count - offer.give.pids.length + offer.get.pids.length;
	const max = g.get("maxRosterSize");
	if (after > max) {
		return `This would put you at ${after} players, over the ${max} limit: you'd have to release ${after - max} before the next game.`;
	}
	return undefined;
};

export const evaluateOffer = async (
	offer: RpgTradeOffer,
	character?: RpgCharacter,
): Promise<RpgTradeEvaluation> => {
	const errors = await validate(offer);
	const assets = new Map(
		[
			...(await getTradeAssets(g.get("userTid"))),
			...(await getTradeAssets(offer.tid)),
		].map((a) => [`${a.kind}${a.id}`, a.label]),
	);
	const labels = (side: RpgTradeOffer["give"]) => [
		...side.pids.map((pid) => assets.get(`player${pid}`) ?? `player ${pid}`),
		...side.dpids.map((dpid) => assets.get(`pick${dpid}`) ?? `pick ${dpid}`),
	];
	const base = {
		giveLabels: labels(offer.give),
		getLabels: labels(offer.get),
	};
	if (errors.length > 0) {
		return { ok: false, errors, ...base };
	}

	const teams = toTradeTeams(offer);
	const s = await trade.summary(teams);
	const dv = await new ValueChangeCalculator().evaluate({
		tid: offer.tid,
		pidsAdd: offer.give.pids,
		pidsRemove: offer.get.pids,
		dpidsAdd: offer.give.dpids,
		dpidsRemove: offer.get.dpids,
		tradingPartnerTid: g.get("userTid"),
	});
	const modifier = character
		? relationshipModifier(await getRelationship(character))
		: 0;
	const adjusted = dv + modifier;
	return {
		ok: true,
		errors: [],
		warning: s.warning ?? undefined,
		verdict: verdictFor(adjusted),
		dv: Math.round(dv * 100) / 100,
		modifier,
		rosterNote: await rosterNoteFor(offer),
		...base,
	};
};

// ZenGM's "What would make this deal work?": asks for up to two more assets from the user's side
export const counterOffer = async (
	offer: RpgTradeOffer,
	character?: RpgCharacter,
): Promise<RpgTradeOffer | undefined> => {
	const teams = await trade.makeItWork(helpers.deepCopy(toTradeTeams(offer)), {
		holdUserConstant: false,
		maxAssetsToAdd: 2,
		valueChangeCalculator: new ValueChangeCalculator(),
	});
	if (!teams) {
		return undefined;
	}
	const counter = fromTradeTeams(teams);
	const evaluation = await evaluateOffer(counter, character);
	if (!evaluation.ok || evaluation.warning || evaluation.verdict !== "accept") {
		return undefined;
	}
	return counter;
};

// Text for the GM's prompt: the decision is made, the character only voices it
export const describeDecision = (
	evaluation: RpgTradeEvaluation,
	counter?: { evaluation: RpgTradeEvaluation },
) => {
	const lines = [
		`The GM offers: you get ${evaluation.giveLabels.join("; ") || "nothing"}. You give ${evaluation.getLabels.join("; ") || "nothing"}.`,
	];
	if (!evaluation.ok) {
		lines.push(`This offer isn't possible: ${evaluation.errors.join(" ")}`);
	} else if (evaluation.warning) {
		lines.push(
			`The league's salary rules block this deal as is: ${evaluation.warning} Explain that it can't be done like this.`,
		);
	} else {
		lines.push(`Your team's decision: ${VERDICT_TEXT[evaluation.verdict!]}`);
		if (evaluation.verdict === "accept") {
			lines.push(
				"Say you'd do this deal. It only happens when the GM approves it on the trade card, so don't say it's done.",
			);
		}
	}
	if (counter) {
		lines.push(
			`Your counteroffer (the game worked it out): you'd do it if you also get ${counter.evaluation.giveLabels.join("; ")} and give ${counter.evaluation.getLabels.join("; ")}. Propose exactly this, nothing else.`,
		);
	} else if (evaluation.ok && evaluation.verdict !== "accept") {
		lines.push(
			"You have no counteroffer. Don't invent one: say what kind of value you'd need, in general terms.",
		);
	}
	return lines.join("\n");
};

export const saveNegotiation = async (n: Omit<RpgNegotiation, "gameDate">) => {
	const db = await getRpgDb();
	const record: RpgNegotiation = { ...n, gameDate: await getGameDate() };
	const id = await db.add("negotiations", record);
	return { ...record, id };
};

export const getNegotiations = async (characterId: string) => {
	const db = await getRpgDb();
	return db.getAllFromIndex("negotiations", "characterId", characterId);
};

// Run only after the player clicks approve. The deal is evaluated again, so nothing stale or invented goes through.
export const executeOffer = async (
	offer: RpgTradeOffer,
	character: RpgCharacter,
	negotiationId?: number,
) => {
	const evaluation = await evaluateOffer(offer, character);
	if (!evaluation.ok) {
		return { done: false, message: evaluation.errors.join(" "), evaluation };
	}
	if (evaluation.warning) {
		return { done: false, message: evaluation.warning, evaluation };
	}
	if (evaluation.verdict !== "accept") {
		return {
			done: false,
			message: "They no longer accept this deal.",
			evaluation,
		};
	}
	const teams = toTradeTeams(offer);
	const onTradeScreen = await getTradeScreenOffer();
	await trade.processTrade(teams, undefined);
	// Same as ZenGM's own trade screen: a completed deal is cleared from it
	if (onTradeScreen?.tid === offer.tid) {
		await trade.clear();
	}
	for (const tid of [teams[0].tid, teams[1].tid]) {
		const t = await idb.cache.teams.get(tid);
		const onlyNewPlayers =
			g.get("userTids").includes(tid) &&
			!g.get("spectator") &&
			t &&
			!t.keepRosterSorted;
		await team.rosterAutoSort(tid, onlyNewPlayers);
	}
	await recordRelationshipEvent(
		character,
		"tradeCompleted",
		`Trade completed: ${evaluation.giveLabels.join(", ")} for ${evaluation.getLabels.join(", ")}`,
	);
	const db = await getRpgDb();
	if (negotiationId !== undefined) {
		const n = await db.get("negotiations", negotiationId);
		if (n) {
			await db.put("negotiations", { ...n, status: "executed" });
		}
	}
	return { done: true, message: "Trade completed.", evaluation };
};

// The deal the player is building on ZenGM's own Trade screen, if any
export const getTradeScreenOffer = async (): Promise<
	RpgTradeOffer | undefined
> => {
	const tr = await idb.cache.trade.get(0);
	if (!tr || tr.teams[0].tid !== g.get("userTid")) {
		return undefined;
	}
	const offer = fromTradeTeams(tr.teams);
	const count =
		offer.give.pids.length +
		offer.give.dpids.length +
		offer.get.pids.length +
		offer.get.dpids.length;
	return count > 0 ? offer : undefined;
};

// Facts for a GM chat when the player has a deal with this GM's team open on the Trade screen. The game's view only:
// legality, how the team values it, and the game's own counter.
export const describeDraftDeal = async (character: RpgCharacter) => {
	const offer = await getTradeScreenOffer();
	if (!offer || offer.tid !== character.tid) {
		return undefined;
	}
	const evaluation = await evaluateOffer(offer, character);
	const lines = [
		`The GM has this deal drafted on the trade screen (not offered yet): you'd get ${evaluation.giveLabels.join("; ") || "nothing"}, and give ${evaluation.getLabels.join("; ") || "nothing"}.`,
	];
	if (!evaluation.ok) {
		lines.push(`It isn't possible: ${evaluation.errors.join(" ")}`);
		return lines.join("\n");
	}
	if (evaluation.warning) {
		lines.push(`Salary rules block it as is: ${evaluation.warning}`);
	}
	lines.push(
		`If offered as is, your team would: ${VERDICT_TEXT[evaluation.verdict!]}`,
	);
	if (evaluation.verdict !== "accept") {
		const counter = await counterOffer(offer, character);
		if (counter) {
			const c = await evaluateOffer(counter, character);
			lines.push(
				`What would make it work for you (worked out by the game): you'd also get ${c.giveLabels.join("; ")}, and give ${c.getLabels.join("; ") || "nothing"}.`,
			);
		}
	}
	lines.push(
		"You only agree to a deal when the GM sends it as an offer. Talk about this draft using only these facts.",
	);
	return lines.join("\n");
};
