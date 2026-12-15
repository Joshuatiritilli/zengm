// Franchise RPG: types shared by the worker and the UI. See docs/rpg/DATABASE_SCHEMA.md.

// In-game date. ZenGM has no calendar dates, so the game date is the season, the phase, and how many games the user's
// team has played.
export type RpgGameDate = {
	season: number;
	phase: number;
	phaseText: string;
	userTeamGamesPlayed: number;
};

// Hidden personality traits, 0-100. Never shown directly to the player (spec 5.2).
export type RpgPersonality = {
	ambition: number;
	loyalty: number;
	ego: number;
	integrity: number;
	competitiveness: number;
	patience: number;
	riskTolerance: number;
	temperament: number;
	intelligence: number;
	charisma: number;
	empathy: number;
	independence: number;
	mediaSensitivity: number;
};

export type RpgCharacterRole = "assistantGm";

export type RpgCharacter = {
	id: string;
	role: RpgCharacterRole;
	firstName: string;
	lastName: string;
	title: string;
	tid: number;
	personality: RpgPersonality;
	// Short descriptions of how this character talks and what they care about
	voice: string;
	background: string;
	createdAt: RpgGameDate;
};

export type RpgConversation = {
	id?: number;
	characterId: string;
	channel: RpgChannel;
	title: string;
	createdAt: RpgGameDate;
	updatedAt: RpgGameDate;
	createdAtMs: number;
	updatedAtMs: number;
};

export type RpgChannel = "office" | "text" | "email" | "phone";

// Structured fields returned with every character reply (spec 25.2). These are proposals, not authoritative changes.
export type RpgProposedAction = {
	type: string;
	description: string;
};

export type RpgIdentifiedCommitment = {
	madeBy: "player" | "character";
	description: string;
	dueBy: string;
};

export type RpgStructuredReply = {
	dialogue: string;
	tone: string;
	proposedActions: RpgProposedAction[];
	commitments: RpgIdentifiedCommitment[];
	memoryNotes: string[];
};

export type RpgToolCallSummary = {
	name: string;
	input: unknown;
	ok: boolean;
};

// One entry in a conversation. "apiContent" holds the exact content blocks sent to or received from the model (needed
// to continue the conversation), while "text" is what the UI displays.
export type RpgMessage = {
	id?: number;
	conversationId: number;
	role: "user" | "assistant";
	kind: "chat" | "toolExchange";
	text: string;
	apiContent: unknown;
	structured?: RpgStructuredReply;
	toolCalls?: RpgToolCallSummary[];
	gameDate: RpgGameDate;
	createdAtMs: number;
};

export type RpgUsageRecord = {
	id?: number;
	conversationId: number;
	model: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadInputTokens: number;
	cacheCreationInputTokens: number;
	createdAtMs: number;
};

export type RpgBridgeStatus =
	| {
			reachable: true;
			configured: boolean;
			provider: string;
			model: string;
			effort: string;
	  }
	| {
			reachable: false;
			error: string;
	  };

export type RpgChatDisplayMessage = {
	id: number;
	role: "user" | "assistant";
	text: string;
	structured?: RpgStructuredReply;
	toolCalls?: RpgToolCallSummary[];
	gameDate: RpgGameDate;
	createdAtMs: number;
};

// Provider-neutral conversation format used between the worker and the local AI bridge. It mirrors the shape of the
// Anthropic Messages API (the bridge passes it through unchanged for Anthropic; other providers would translate).
// Blocks the game doesn't need to understand, like the model's reasoning blocks, are kept opaque and sent back as-is.
export type RpgTextBlock = { type: "text"; text: string };
export type RpgToolUseBlock = {
	type: "tool_use";
	id: string;
	name: string;
	input: unknown;
};
export type RpgToolResultBlock = {
	type: "tool_result";
	tool_use_id: string;
	content: string;
	is_error?: boolean;
};
export type RpgOpaqueBlock = { type: string; [key: string]: unknown };
export type RpgContentBlock =
	| RpgTextBlock
	| RpgToolUseBlock
	| RpgToolResultBlock
	| RpgOpaqueBlock;
export type RpgApiMessage = {
	role: "user" | "assistant";
	content: RpgContentBlock[];
};
export type RpgToolDefinition = {
	name: string;
	description: string;
	input_schema: {
		type: "object";
		properties: Record<string, unknown>;
		required: string[];
	};
};
