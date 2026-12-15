// Franchise RPG: talks to the local AI bridge (tools/lib/rpgBridge.ts) that runs in the dev server and holds the API
// key. The worker never sees the key.

import type {
	RpgApiMessage,
	RpgBridgeStatus,
	RpgContentBlock,
	RpgToolDefinition,
} from "../../../common/rpgTypes.ts";

const HEADERS = {
	"Content-Type": "application/json",
	"X-RPG-Client": "1",
};

export class RpgBridgeError extends Error {
	code: string | undefined;
	constructor(message: string, code?: string) {
		super(message);
		this.code = code;
	}
}

export const getBridgeStatus = async (): Promise<RpgBridgeStatus> => {
	try {
		const response = await fetch("/api/rpg/v1/status", { headers: HEADERS });
		if (!response.ok) {
			return {
				reachable: false,
				error: `AI bridge returned status ${response.status}`,
			};
		}
		const json = await response.json();
		return {
			reachable: true,
			configured: !!json.configured,
			provider: String(json.provider),
			model: String(json.model),
			effort: String(json.effort),
		};
	} catch {
		return {
			reachable: false,
			error:
				"Could not reach the local AI bridge. Start the game with `node --run dev`.",
		};
	}
};

export type BridgeChatRequest = {
	system: string[];
	messages: RpgApiMessage[];
	tools: RpgToolDefinition[];
	outputSchema?: Record<string, unknown>;
};

export type BridgeChatResponse = {
	content: RpgContentBlock[];
	stopReason: string | null;
	model: string;
	usage: {
		inputTokens: number;
		outputTokens: number;
		cacheReadInputTokens: number;
		cacheCreationInputTokens: number;
	};
};

export const bridgeChat = async (
	request: BridgeChatRequest,
): Promise<BridgeChatResponse> => {
	let response;
	try {
		response = await fetch("/api/rpg/v1/chat", {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify(request),
		});
	} catch {
		throw new RpgBridgeError(
			"Could not reach the local AI bridge. Start the game with `node --run dev`.",
			"unreachable",
		);
	}
	let json;
	try {
		json = await response.json();
	} catch {
		throw new RpgBridgeError(
			`AI bridge returned an invalid response (status ${response.status}).`,
		);
	}
	if (!response.ok) {
		throw new RpgBridgeError(
			typeof json?.error === "string"
				? json.error
				: `AI bridge error (status ${response.status})`,
			json?.code,
		);
	}
	return json as BridgeChatResponse;
};
