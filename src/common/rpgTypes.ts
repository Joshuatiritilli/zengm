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

export type RpgCharacterRole =
	| "assistantGm"
	| "headCoach"
	| "owner"
	| "rivalGm"
	| "player";

// What a character can know about the user's team. "internal": staff and ownership see everything, including private
// finances. "external": other teams' GMs see public information only. "player": a player sees his own situation, the
// roster and public information.
export type RpgKnowledge = "internal" | "external" | "player";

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
	// What they want, most important first (spec 5.3)
	motivations: string[];
	knowledge: RpgKnowledge;
	// Players are linked to ZenGM players; their team and situation always come from ZenGM
	pid?: number;
	createdAt: RpgGameDate;
};

// How one character feels about another (spec 5.4). Directional: A's view of B is separate from B's view of A. Values
// are -100 to 100 and only change by bounded amounts from validated events, never set by the model.
export type RpgRelationship = {
	id: string; // `${fromId}|${toId}`
	fromId: string;
	toId: string;
	trust: number;
	respect: number;
	rapport: number;
	history: {
		gameDate: RpgGameDate;
		reason: string;
		trust?: number;
		respect?: number;
		rapport?: number;
	}[];
};

// The human player's id in relationships
export const RPG_PLAYER_ID = "gm";

// How the game can verify a promise on its own. Baselines are captured when the promise is made.
export type RpgCommitmentCheck =
	| {
			type: "budget";
			item: "scouting" | "coaching" | "health" | "facilities";
			baseline: number;
	  }
	| {
			type: "minutes";
			pid: number;
			baselineMin: number;
			baselineGp: number;
			baselineAvg: number;
	  }
	| { type: "extension"; pid: number; baselineExp: number }
	| { type: "manual" };

export type RpgConversation = {
	id?: number;
	characterId: string;
	channel: RpgChannel;
	title: string;
	createdAt: RpgGameDate;
	updatedAt: RpgGameDate;
	createdAtMs: number;
	updatedAtMs: number;
	// Running summary of older messages, so long conversations don't need their whole history in the prompt
	summary?: string;
	summarizedThroughMessageId?: number;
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
	// How the character feels about the GM after this message. Moves rapport by a small, capped amount.
	feeling?: "warmer" | "same" | "cooler";
	proposedActions: RpgProposedAction[];
	commitments: RpgIdentifiedCommitment[];
	memoryNotes: string[];
};

export type RpgToolCallSummary = {
	name: string;
	input: unknown;
	ok: boolean;
};

// One entry in a conversation. "text" is what was said. "apiContent" only exists on messages saved by the first
// (Anthropic-only) version and is no longer sent to models; "toolExchange" messages from that version are skipped.
export type RpgMessage = {
	id?: number;
	conversationId: number;
	role: "user" | "assistant";
	kind: "chat" | "toolExchange";
	text: string;
	apiContent?: unknown;
	structured?: RpgStructuredReply;
	toolCalls?: RpgToolCallSummary[];
	gameDate: RpgGameDate;
	createdAtMs: number;
	trade?: RpgTradeAttachment;
	// How the reply was produced, for the AI settings page and debugging
	meta?: {
		provider?: string;
		model?: string;
		ms?: number;
		promptTokens?: number;
		attempts?: number;
	};
};

// Long-term character memory, stored in the game database (not in the model). Each memory belongs to exactly one
// character, which is how characters are kept from knowing each other's private conversations.
export type RpgMemory = {
	id?: number;
	characterId: string;
	kind: "note" | "commitment";
	text: string;
	madeBy?: "player" | "character";
	dueBy?: string;
	status: "open" | "kept" | "broken" | "none";
	significance: number;
	gameDate: RpgGameDate;
	createdAtMs: number;
	conversationId?: number;
	sourceMessageId?: number;
	// Commitments only: how the game checks it, when it's due, and what happened
	check?: RpgCommitmentCheck;
	due?: { season: number; phase: number; text: string };
	resolvedAt?: RpgGameDate;
	resolution?: string;
};

export type RpgUsageRecord = {
	id?: number;
	conversationId: number;
	task?: string;
	provider?: string;
	model: string;
	inputTokens: number;
	outputTokens: number;
	// True if the provider didn't report token counts and these are estimates
	estimated?: boolean;
	ms?: number;
	cacheReadInputTokens?: number;
	cacheCreationInputTokens?: number;
	createdAtMs: number;
};

export type RpgAiStatus = {
	reachable: boolean;
	ready: boolean;
	provider?: string;
	providerLabel?: string;
	model?: string;
	paid?: boolean;
	contextWindow?: number;
	code?: string;
	message: string;
	queue?: { active: number; waiting: number };
	stats?: {
		requests: number;
		failures: number;
		avgMs: number;
		lastMs: number;
		inputTokens: number;
		outputTokens: number;
		lastInputTokens: number;
		lastOutputTokens: number;
		lastError: string;
	};
};

export type RpgStreamState = {
	phase:
		| "waiting"
		| "queued"
		| "preparing"
		| "lookingUp"
		| "writing"
		| "retrying"
		| "summarizing"
		| "done"
		| "error"
		| "cancelled";
	text: string;
	error?: string;
};

export type RpgChatDisplayMessage = {
	id: number;
	meta?: RpgMessage["meta"];
	role: "user" | "assistant";
	text: string;
	structured?: RpgStructuredReply;
	toolCalls?: RpgToolCallSummary[];
	gameDate: RpgGameDate;
	createdAtMs: number;
	trade?: RpgTradeAttachment;
};

export type RpgContact = {
	id: string;
	role: RpgCharacterRole;
	name: string;
	title: string;
	group: "Your staff" | "Ownership" | "Your players" | "Other GMs";
	exists: boolean;
};

export type RpgPromiseDisplay = {
	id: number;
	characterId: string;
	characterName: string;
	madeBy: "player" | "character";
	text: string;
	dueText: string;
	status: RpgMemory["status"];
	checkable: boolean;
	overdue: boolean;
	resolution?: string;
	resolvedAt?: RpgGameDate;
};

// Phase 3: trade negotiations. The engine (ZenGM's trade code) decides; characters only voice the decision.
export type RpgTradeSide = { pids: number[]; dpids: number[] };

export type RpgTradeOffer = {
	tid: number; // the other team
	give: RpgTradeSide; // from the user's team
	get: RpgTradeSide; // from the other team
};

export type RpgTradeVerdict = "accept" | "close" | "bad" | "insulting";

export type RpgTradeAsset = {
	kind: "player" | "pick";
	id: number;
	label: string; // "Dyson Daniels, G, 24, ovr 58, $25.0M thru 2030" or "2027 1st round pick"
	untradable?: string;
};

export type RpgTradeEvaluation = {
	ok: boolean;
	errors: string[]; // invalid offer (wrong team, untradable, trades blocked)
	warning?: string; // ZenGM's salary cap rule warning: the trade can't be made as is
	verdict?: RpgTradeVerdict;
	dv?: number; // ZenGM's value change for the other team (positive = they gain)
	modifier?: number; // relationship nudge added to dv, capped
	giveLabels: string[];
	getLabels: string[];
	rosterNote?: string;
};

export type RpgNegotiation = {
	id?: number;
	characterId: string;
	conversationId?: number;
	tid: number;
	offer: RpgTradeOffer;
	evaluation: RpgTradeEvaluation;
	counter?: RpgTradeOffer;
	status: "proposed" | "countered" | "executed" | "declined";
	gameDate: RpgGameDate;
};

// Shown as a trade card under the GM's reply: the engine's decision and, if any, its counteroffer
export type RpgTradeAttachment = {
	negotiationId: number;
	offer: RpgTradeOffer;
	evaluation: RpgTradeEvaluation;
	counter?: { offer: RpgTradeOffer; evaluation: RpgTradeEvaluation };
	executed?: boolean;
};
