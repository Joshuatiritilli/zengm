// Franchise RPG: the worker's connection to the local AI bridge (tools/lib/rpg/bridge.ts). Every gameplay system goes
// through this one client; none of them know which provider or model is behind it.

import type { RpgAiStatus } from "../../../../common/rpgTypes.ts";

const HEADERS = {
	"Content-Type": "application/json",
	"X-RPG-Client": "1",
};

export class RpgAiError extends Error {
	code: string | undefined;
	constructor(message: string, code?: string) {
		super(message);
		this.code = code;
	}
}

const UNREACHABLE =
	"Can't reach the game's local AI service. Start the game with `node --run dev` from the project folder.";

export type AiTask = "dialogue" | "complex" | "summary";

export type AiMessage = {
	role: "system" | "user" | "assistant";
	content: string;
};

export type AiSettingsSummary = {
	provider: string;
	model: string;
	contextWindow: number;
	maxResponseTokens: number;
	maxRetries: number;
	streaming: boolean;
	narrativeFrequency: string;
};

export const getAiStatus = async (): Promise<RpgAiStatus> => {
	try {
		const response = await fetch("/api/rpg/v1/status", { headers: HEADERS });
		if (!response.ok) {
			return {
				reachable: false,
				ready: false,
				message: `AI service returned status ${response.status}.`,
			};
		}
		const json = await response.json();
		return { reachable: true, ...json };
	} catch {
		return { reachable: false, ready: false, message: UNREACHABLE };
	}
};

export const getAiSettingsSummary = async (): Promise<AiSettingsSummary> => {
	let response;
	try {
		response = await fetch("/api/rpg/v1/settings", { headers: HEADERS });
	} catch {
		throw new RpgAiError(UNREACHABLE, "unreachable");
	}
	if (!response.ok) {
		throw new RpgAiError(`AI settings unavailable (${response.status}).`);
	}
	const { settings } = await response.json();
	return {
		provider: settings.provider,
		model: settings.model,
		contextWindow: settings.contextWindow,
		maxResponseTokens: settings.maxResponseTokens,
		maxRetries: settings.maxRetries,
		streaming: settings.streaming,
		narrativeFrequency: settings.narrativeFrequency,
	};
};

export type GenerateResult = {
	text: string;
	model: string;
	provider: string;
	inputTokens?: number;
	outputTokens?: number;
	ms: number;
};

export const generate = async ({
	task,
	messages,
	schema,
	maxTokens,
	signal,
	onDelta,
	onQueued,
}: {
	task: AiTask;
	messages: AiMessage[];
	schema?: Record<string, unknown>;
	maxTokens?: number;
	signal?: AbortSignal;
	onDelta?: (fullText: string) => void;
	onQueued?: (queued: boolean) => void;
}): Promise<GenerateResult> => {
	let response;
	try {
		response = await fetch("/api/rpg/v1/generate", {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ task, messages, schema, maxTokens }),
			signal,
		});
	} catch {
		if (signal?.aborted) {
			throw new RpgAiError("Request cancelled.", "cancelled");
		}
		throw new RpgAiError(UNREACHABLE, "unreachable");
	}

	if (!response.ok || !response.body) {
		let message = `AI service error (status ${response.status}).`;
		let code;
		try {
			const json = await response.json();
			message = json.error ?? message;
			code = json.code;
		} catch {
			// ignore
		}
		throw new RpgAiError(message, code);
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let text = "";
	let result: GenerateResult | undefined;

	const handleLine = (line: string) => {
		const event = JSON.parse(line);
		if (event.type === "delta") {
			text += event.text;
			onDelta?.(text);
		} else if (event.type === "queued") {
			onQueued?.(true);
		} else if (event.type === "started") {
			onQueued?.(false);
		} else if (event.type === "done") {
			result = {
				text: event.text ?? text,
				model: event.model,
				provider: event.provider,
				inputTokens: event.inputTokens,
				outputTokens: event.outputTokens,
				ms: event.ms,
			};
		} else if (event.type === "error") {
			throw new RpgAiError(event.message, event.code);
		}
	};

	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			let index;
			while ((index = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, index).trim();
				buffer = buffer.slice(index + 1);
				if (line) {
					handleLine(line);
				}
			}
		}
		if (buffer.trim()) {
			handleLine(buffer.trim());
		}
	} catch (error) {
		if (error instanceof RpgAiError) {
			throw error;
		}
		if (signal?.aborted) {
			throw new RpgAiError("Request cancelled.", "cancelled");
		}
		throw new RpgAiError(
			"The connection to the AI service was interrupted.",
			"interrupted",
		);
	}

	if (!result) {
		throw new RpgAiError("The AI service ended without a reply.");
	}
	return result;
};
