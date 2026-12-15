// Franchise RPG: functions the UI can call with toWorker("rpg", ...)
import {
	ASSISTANT_GM_ID,
	getBridgeStatus,
	getConversationDisplay,
	getOrCreateAssistantGm,
	getUsageSummary,
	listConversations,
	sendMessageToCharacter,
} from "../core/rpg/index.ts";

const getStatus = () => getBridgeStatus();

const getOffice = async () => {
	const character = await getOrCreateAssistantGm();
	const conversations = (await listConversations()).filter(
		(c) => c.characterId === ASSISTANT_GM_ID,
	);
	return {
		// Hidden personality numbers stay in the worker; the UI only gets public info
		character: {
			id: character.id,
			firstName: character.firstName,
			lastName: character.lastName,
			title: character.title,
			background: character.background,
		},
		conversations,
		usage: await getUsageSummary(),
	};
};

const getConversation = (conversationId: number) =>
	getConversationDisplay(conversationId);

const sendMessage = (param: { conversationId?: number; text: string }) =>
	sendMessageToCharacter(param);

export default {
	getConversation,
	getOffice,
	getStatus,
	sendMessage,
};
