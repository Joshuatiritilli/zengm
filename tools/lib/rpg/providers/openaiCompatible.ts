// Adapter for OpenAI-compatible chat completion APIs: LM Studio, OpenAI, Google Gemini (OpenAI endpoint), Groq,
// OpenRouter and custom servers (llama.cpp server, vLLM, etc.).
import {
	connectionError,
	ProviderError,
	readLines,
	type AdapterFactory,
} from "./types.ts";

export const createOpenAiCompatibleAdapter: AdapterFactory = (config) => {
	const base = config.baseUrl.replace(/\/+$/, "");
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (config.apiKey) {
		headers.Authorization = `Bearer ${config.apiKey}`;
	}

	const requireBase = () => {
		if (!base) {
			throw new ProviderError("No server address is set for this provider.");
		}
	};

	const listModels = async (signal: AbortSignal) => {
		requireBase();
		let response;
		try {
			response = await fetch(`${base}/models`, { headers, signal });
		} catch (error) {
			throw connectionError(base, "the AI server", error);
		}
		if (response.status === 401 || response.status === 403) {
			throw new ProviderError(
				"The server rejected the API key.",
				"auth_failed",
			);
		}
		if (!response.ok) {
			throw new ProviderError(`Model list failed (status ${response.status}).`);
		}
		const json: any = await response.json();
		return ((json.data ?? []) as any[]).map((m) => ({
			name: String(m.id).replace(/^models\//, ""),
		}));
	};

	return {
		async check(signal) {
			try {
				const models = await listModels(signal);
				return {
					ok: true,
					message: `Connected. ${models.length} model${models.length === 1 ? "" : "s"} available.`,
				};
			} catch (error) {
				return { ok: false, message: (error as Error).message };
			}
		},

		listModels,

		async generate(request, onDelta, signal) {
			requireBase();
			const body: Record<string, unknown> = {
				model: request.model,
				messages: request.messages,
				max_tokens: request.maxTokens,
				temperature: request.temperature,
				stream: request.stream,
			};
			if (request.stream) {
				body.stream_options = { include_usage: true };
			}
			if (request.schema) {
				const mode = config.jsonMode ?? "schema";
				if (mode === "schema") {
					body.response_format = {
						type: "json_schema",
						json_schema: { name: "reply", schema: request.schema },
					};
				} else if (mode === "object") {
					body.response_format = { type: "json_object" };
				}
			}

			let response;
			try {
				response = await fetch(`${base}/chat/completions`, {
					method: "POST",
					headers,
					body: JSON.stringify(body),
					signal,
				});
			} catch (error) {
				throw connectionError(base, "the AI server", error);
			}
			if (!response.ok) {
				let detail = "";
				try {
					const json: any = await response.json();
					detail = json.error?.message ?? JSON.stringify(json).slice(0, 300);
				} catch {
					// ignore
				}
				if (response.status === 401 || response.status === 403) {
					throw new ProviderError(
						"The server rejected the API key.",
						"auth_failed",
					);
				}
				if (response.status === 429) {
					throw new ProviderError(
						"The AI server is rate limiting requests. Try again soon.",
						"rate_limited",
					);
				}
				throw new ProviderError(
					`AI server error (${response.status}): ${detail || response.statusText}`,
				);
			}

			if (!request.stream) {
				const json: any = await response.json();
				const text = json.choices?.[0]?.message?.content ?? "";
				onDelta(text);
				return {
					text,
					model: json.model ?? request.model,
					inputTokens: json.usage?.prompt_tokens,
					outputTokens: json.usage?.completion_tokens,
				};
			}

			let text = "";
			let model = request.model;
			let inputTokens: number | undefined;
			let outputTokens: number | undefined;
			try {
				for await (const line of readLines(response.body!)) {
					if (!line.startsWith("data:")) {
						continue;
					}
					const data = line.slice(5).trim();
					if (data === "[DONE]") {
						break;
					}
					const chunk = JSON.parse(data);
					if (chunk.error) {
						throw new ProviderError(
							`AI server error: ${chunk.error.message ?? chunk.error}`,
						);
					}
					model = chunk.model ?? model;
					const delta = chunk.choices?.[0]?.delta?.content ?? "";
					if (delta) {
						text += delta;
						onDelta(delta);
					}
					if (chunk.usage) {
						inputTokens = chunk.usage.prompt_tokens;
						outputTokens = chunk.usage.completion_tokens;
					}
				}
			} catch (error) {
				if (error instanceof ProviderError) {
					throw error;
				}
				throw connectionError(base, "the AI server", error);
			}
			return { text, model, inputTokens, outputTokens };
		},
	};
};
