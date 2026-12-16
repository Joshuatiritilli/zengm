// Franchise RPG: functions the UI can call with toWorker("rpg", ...)
import {
	ASSISTANT_GM_ID,
	cancelRequest,
	getAiStatus,
	getCharacterMemories,
	getConversationDisplay,
	getOrCreateAssistantGm,
	getStreamState,
	getUsageSummary,
	listConversations,
	regenerateLastReply,
	sendMessageToCharacter,
} from "../core/rpg/index.ts";

const getStatus = () => getAiStatus();

const getOffice = async () => {
	const character = await getOrCreateAssistantGm();
	const conversations = (await listConversations()).filter(
		(c) => c.characterId === ASSISTANT_GM_ID,
	);
	const memories = await getCharacterMemories(character.id);
	return {
		// Hidden personality numbers stay in the worker; the UI only gets public info
		character: {
			id: character.id,
			firstName: character.firstName,
			lastName: character.lastName,
			title: character.title,
			background: character.background,
		},
		conversations: conversations.map(({ summary, ...c }) => ({
			...c,
			hasSummary: summary !== undefined,
		})),
		openCommitments: memories
			.filter((m) => m.kind === "commitment" && m.status === "open")
			.map((m) => ({
				id: m.id!,
				text: m.text,
				madeBy: m.madeBy,
				dueBy: m.dueBy,
			})),
		memoryCount: memories.length,
		usage: await getUsageSummary(),
	};
};

const getConversation = (conversationId: number) =>
	getConversationDisplay(conversationId);

const sendMessage = (param: {
	conversationId?: number;
	text: string;
	requestId?: string;
}) => sendMessageToCharacter(param);

const regenerate = (param: { conversationId: number; requestId?: string }) =>
	regenerateLastReply(param);

const getStream = (requestId: string) => getStreamState(requestId);

const cancel = (requestId: string) => cancelRequest(requestId);

export default {
	cancel,
	getConversation,
	getOffice,
	getStatus,
	getStream,
	regenerate,
	sendMessage,
};
