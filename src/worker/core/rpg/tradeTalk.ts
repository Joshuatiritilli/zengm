// Trade offers made in a conversation with another team's GM. The engine evaluates the offer (trades.ts), the GM
// voices that decision in the chat, and a trade card under the reply lets the player approve it. See trades.ts.

import type {
	RpgConversation,
	RpgTradeAttachment,
	RpgTradeOffer,
} from "../../../common/rpgTypes.ts";
import { getCharacter } from "./characters.ts";
import { detectPlayers } from "./facts.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { runTurn } from "./conversation.ts";
import { getRpgDb } from "./db.ts";
import { recordRelationshipEvent } from "./relationships.ts";
import {
	counterOffer,
	describeDecision,
	evaluateOffer,
	executeOffer,
	saveNegotiation,
} from "./trades.ts";

const rivalFor = async (characterId: string, tid: number) => {
	const character = await getCharacter(characterId);
	if (!character || character.role !== "rivalGm" || character.tid !== tid) {
		throw new Error("Trades are negotiated with that team's GM.");
	}
	return character;
};

export const proposeTrade = async ({
	conversationId,
	characterId,
	channel,
	offer,
	note,
	requestId,
}: {
	conversationId?: number;
	characterId: string;
	channel?: RpgConversation["channel"];
	offer: RpgTradeOffer;
	note?: string;
	requestId?: string;
}) => {
	const character = await rivalFor(characterId, offer.tid);
	const evaluation = await evaluateOffer(offer, character);
	let counter: RpgTradeAttachment["counter"];
	if (evaluation.ok && !evaluation.warning && evaluation.verdict !== "accept") {
		const counterOfferValue = await counterOffer(offer, character);
		if (counterOfferValue) {
			counter = {
				offer: counterOfferValue,
				evaluation: await evaluateOffer(counterOfferValue, character),
			};
		}
	}
	const negotiation = await saveNegotiation({
		characterId: character.id,
		conversationId,
		tid: offer.tid,
		offer,
		evaluation,
		counter: counter?.offer,
		status: counter ? "countered" : "proposed",
	});

	const offerText = `Trade offer: I send you ${evaluation.giveLabels.join("; ") || "nothing"}, you send me ${evaluation.getLabels.join("; ") || "nothing"}.${note?.trim() ? ` ${note.trim()}` : ""}`;

	return runTurn({
		requestId: requestId ?? `req-${Date.now()}`,
		conversationId,
		characterId: character.id,
		channel,
		text: offerText,
		regenerate: false,
		decision: describeDecision(evaluation, counter),
		verdict: evaluation.ok && !evaluation.warning ? evaluation.verdict : "bad",
		trade: {
			negotiationId: negotiation.id!,
			offer,
			evaluation,
			counter,
		},
		afterReply: async (c) => {
			if (evaluation.verdict === "insulting") {
				await recordRelationshipEvent(c, "tradeLowball", "Lowball trade offer");
			}
		},
	});
};

// The player approved a deal on a trade card: the offer itself, or the GM's counter
export const approveTrade = async ({
	messageId,
	useCounter,
}: {
	messageId: number;
	useCounter: boolean;
}) => {
	const db = await getRpgDb();
	const message = await db.get("messages", messageId);
	if (!message?.trade) {
		throw new Error("That trade is no longer available.");
	}
	const conversation = await db.get("conversations", message.conversationId);
	const character = conversation
		? await getCharacter(conversation.characterId)
		: undefined;
	if (!character) {
		throw new Error("That GM isn't available.");
	}
	if (message.trade.executed) {
		return { done: false, message: "This trade was already made." };
	}
	const offer =
		useCounter && message.trade.counter
			? message.trade.counter.offer
			: message.trade.offer;
	const result = await executeOffer(
		offer,
		character,
		message.trade.negotiationId,
	);
	if (result.done) {
		await db.put("messages", {
			...message,
			trade: { ...message.trade, executed: true },
		});
	}
	return { done: result.done, message: result.message };
};

// Prefill the trade card from what the player typed: their players go out, the other team's come back
export const suggestOfferFromText = async (
	characterId: string,
	text: string,
): Promise<RpgTradeOffer | undefined> => {
	const character = await getCharacter(characterId);
	if (!character || character.role !== "rivalGm") {
		return undefined;
	}
	const offer: RpgTradeOffer = {
		tid: character.tid,
		give: { pids: [], dpids: [] },
		get: { pids: [], dpids: [] },
	};
	for (const pid of await detectPlayers(text)) {
		const p = await idb.cache.players.get(pid);
		if (p?.tid === g.get("userTid")) {
			offer.give.pids.push(pid);
		} else if (p?.tid === character.tid) {
			offer.get.pids.push(pid);
		}
	}
	return offer.give.pids.length + offer.get.pids.length > 0 ? offer : undefined;
};
