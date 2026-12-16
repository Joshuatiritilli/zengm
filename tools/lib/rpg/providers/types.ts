import type { AiSettings, ProviderConfig } from "../settings.ts";

export type ChatMessage = {
	role: "system" | "user" | "assistant";
	content: string;
};

export type GenerateRequest = {
	model: string;
	messages: ChatMessage[];
	schema?: Record<string, unknown>;
	maxTokens: number;
	temperature: number;
	contextWindow: number;
	reasoning: boolean;
	stream: boolean;
	keepAlive: string;
};

export type GenerateResult = {
	text: string;
	model: string;
	inputTokens?: number;
	outputTokens?: number;
};

export type ModelInfo = {
	name: string;
	sizeBytes?: number;
	parameterSize?: string;
	quantization?: string;
};

export type CheckResult = {
	ok: boolean;
	message: string;
	version?: string;
	loadedModels?: string[];
};

export interface ProviderAdapter {
	check(signal: AbortSignal): Promise<CheckResult>;
	listModels(signal: AbortSignal): Promise<ModelInfo[]>;
	generate(
		request: GenerateRequest,
		onDelta: (text: string) => void,
		signal: AbortSignal,
	): Promise<GenerateResult>;
}

export type AdapterFactory = (
	config: ProviderConfig,
	settings: AiSettings,
) => ProviderAdapter;

export class ProviderError extends Error {
	code: string;
	constructor(message: string, code = "provider_error") {
		super(message);
		this.code = code;
	}
}

// Read a streamed HTTP body line by line (NDJSON or SSE)
export async function* readLines(body: ReadableStream<Uint8Array>) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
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
			if (line !== "") {
				yield line;
			}
		}
	}
	buffer += decoder.decode();
	if (buffer.trim() !== "") {
		yield buffer.trim();
	}
}

export const connectionError = (url: string, what: string, error: unknown) => {
	if ((error as Error)?.name === "AbortError") {
		return new ProviderError("Request cancelled.", "cancelled");
	}
	const detail = (error as Error)?.message ?? "";
	const hint =
		what === "Ollama"
			? "Make sure Ollama is running (open the Ollama app, or run `ollama serve` in a terminal)."
			: detail === "fetch failed"
				? "Check that the server is running and the address is right."
				: detail;
	return new ProviderError(
		`Could not connect to ${what} at ${url}. ${hint}`.trim(),
		"unreachable",
	);
};
