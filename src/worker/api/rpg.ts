// Franchise RPG: functions the UI can call with toWorker("rpg", ...)
import type {
	RpgConversation,
	RpgTradeOffer,
	RpgPromiseDisplay,
} from "../../common/rpgTypes.ts";
import {
	ASSISTANT_GM_ID,
	cancelRequest,
	characterName,
	describeDue,
	describeRelationship,
	evaluateCommitments,
	getAiStatus,
	getCharacter,
	getConversationDisplay,
	getGameDate,
	getRelationship,
	getRpgDb,
	getStreamState,
	getUsageSummary,
	isOverdue,
	listContacts,
	listConversations,
	regenerateLastReply,
	sendMessageToCharacter,
	approveTrade,
	getTradeAssets,
	proposeTrade,
	suggestOfferFromText,
	getTradeScreenOffer,
	rivalGmId,
} from "../core/rpg/index.ts";
import { g } from "../util/index.ts";

const getStatus = () => getAiStatus();

const getPromises = async (): Promise<RpgPromiseDisplay[]> => {
	const db = await getRpgDb();
	const memories = (await db.getAll("memories")).filter(
		(m) => m.kind === "commitment",
	);
	const names = new Map<string, string>();
	const output: RpgPromiseDisplay[] = [];
	for (const m of memories) {
		if (!names.has(m.characterId)) {
			const c = await getCharacter(m.characterId);
			names.set(m.characterId, c ? characterName(c) : "Unknown");
		}
		output.push({
			id: m.id!,
			characterId: m.characterId,
			characterName: names.get(m.characterId)!,
			madeBy: m.madeBy ?? "player",
			text: m.text,
			dueText: describeDue(m),
			status: m.status,
			checkable: !!m.check && m.check.type !== "manual",
			overdue: isOverdue(m),
			resolution: m.resolution,
			resolvedAt: m.resolvedAt,
		});
	}
	// Open first, newest first
	return output.sort(
		(a, b) =>
			Number(b.status === "open") - Number(a.status === "open") || b.id - a.id,
	);
};

const getOffice = async (characterId: string = ASSISTANT_GM_ID) => {
	await evaluateCommitments();
	const today = await getGameDate();
	const character = await getCharacter(characterId);
	if (!character) {
		throw new Error("That person isn't available.");
	}
	const relationship = await getRelationship(character);
	const conversations = (await listConversations()).filter(
		(c) => c.characterId === character.id,
	);
	return {
		// Hidden personality numbers stay in the worker; the UI only gets public info
		character: {
			id: character.id,
			role: character.role,
			firstName: character.firstName,
			lastName: character.lastName,
			title: character.title,
			background: character.background,
		},
		relationship: describeRelationship(relationship),
		conversations: conversations.map(
			({
				summary,
				...c
			}): Omit<RpgConversation, "summary"> & {
				hasSummary: boolean;
			} => ({
				...c,
				hasSummary: summary !== undefined,
			}),
		),
		contacts: await listContacts(),
		promises: await getPromises(),
		// Promises decided today stay announced until the game moves on
		resolutions: (await getPromises())
			.filter(
				(p) =>
					(p.status === "kept" || p.status === "broken") &&
					p.resolvedAt !== undefined &&
					p.resolvedAt.season === today.season &&
					p.resolvedAt.phase === today.phase &&
					p.resolvedAt.userTeamGamesPlayed === today.userTeamGamesPlayed,
			)
			.map((p) => ({
				text: p.text,
				characterName: p.characterName,
				status: p.status,
				reason: p.resolution ?? "",
			})),
		usage: await getUsageSummary(),
	};
};

const getConversation = (conversationId: number) =>
	getConversationDisplay(conversationId);

const sendMessage = (param: {
	conversationId?: number;
	characterId?: string;
	channel?: RpgConversation["channel"];
	text: string;
	requestId?: string;
}) => sendMessageToCharacter(param);

const regenerate = (param: { conversationId: number; requestId?: string }) =>
	regenerateLastReply(param);

const getStream = (requestId: string) => getStreamState(requestId);

const cancel = (requestId: string) => cancelRequest(requestId);

// Both sides' tradable assets for the trade card
const getTradeBoard = async (characterId: string) => {
	const character = await getCharacter(characterId);
	if (!character || character.role !== "rivalGm") {
		throw new Error("Trades are negotiated with another team's GM.");
	}
	return {
		tid: character.tid,
		userTid: g.get("userTid"),
		mine: await getTradeAssets(g.get("userTid")),
		theirs: await getTradeAssets(character.tid),
	};
};

// The deal on ZenGM's Trade screen, and whose GM to talk to about it
const getTradeScreenDeal = async () => {
	const offer = await getTradeScreenOffer();
	if (!offer) {
		return undefined;
	}
	const t = g.get("teamInfoCache")[offer.tid];
	return {
		offer,
		characterId: rivalGmId(offer.tid),
		teamName: t ? `${t.region} ${t.name}` : "that team",
	};
};

const offerTrade = (param: {
	conversationId?: number;
	characterId: string;
	channel?: RpgConversation["channel"];
	offer: RpgTradeOffer;
	note?: string;
	requestId?: string;
}) => proposeTrade(param);

const approve = (param: { messageId: number; useCounter: boolean }) =>
	approveTrade(param);

const suggestOffer = (param: { characterId: string; text: string }) =>
	suggestOfferFromText(param.characterId, param.text);

export default {
	approve,
	getTradeBoard,
	getTradeScreenDeal,
	offerTrade,
	suggestOffer,
	cancel,
	getConversation,
	getOffice,
	getStatus,
	getStream,
	regenerate,
	sendMessage,
};
