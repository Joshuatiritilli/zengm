// Anthropic adapter (paid, opt-in). Uses the official SDK.
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError, type AdapterFactory } from "./types.ts";

export const createAnthropicAdapter: AdapterFactory = (config) => {
	const getClient = () => {
		if (!config.apiKey) {
			throw new ProviderError(
				"No Anthropic API key is saved. Add one in AI Settings.",
				"auth_missing",
			);
		}
		return new Anthropic({
			apiKey: config.apiKey,
			baseURL:
				config.baseUrl && config.baseUrl !== "https://api.anthropic.com"
					? config.baseUrl
					: undefined,
		});
	};

	const toError = (error: unknown) => {
		if (error instanceof ProviderError) {
			return error;
		}
		if (error instanceof Anthropic.APIUserAbortError) {
			return new ProviderError("Request cancelled.", "cancelled");
		}
		if (error instanceof Anthropic.AuthenticationError) {
			return new ProviderError(
				"The Anthropic API key was rejected.",
				"auth_failed",
			);
		}
		if (error instanceof Anthropic.RateLimitError) {
			return new ProviderError(
				"Anthropic is rate limiting requests. Try again soon.",
				"rate_limited",
			);
		}
		if (error instanceof Anthropic.APIConnectionError) {
			return new ProviderError(
				"Could not connect to Anthropic. Check your internet connection.",
				"unreachable",
			);
		}
		if (error instanceof Anthropic.APIError) {
			return new ProviderError(`Anthropic error: ${error.message}`);
		}
		return new ProviderError((error as Error)?.message ?? String(error));
	};

	return {
		async check(signal) {
			try {
				const models = await this.listModels(signal);
				return {
					ok: true,
					message: `Connected to Anthropic. ${models.length} models available.`,
				};
			} catch (error) {
				return { ok: false, message: toError(error).message };
			}
		},

		async listModels(signal) {
			try {
				const page = await getClient().models.list({ limit: 100 }, { signal });
				return page.data.map((m) => ({ name: m.id }));
			} catch (error) {
				throw toError(error);
			}
		},

		async generate(request, onDelta, signal) {
			const system = request.messages
				.filter((m) => m.role === "system")
				.map((m) => m.content)
				.join("\n\n");
			const messages: Anthropic.MessageParam[] = request.messages
				.filter((m) => m.role !== "system")
				.map((m) => ({
					role: m.role as "user" | "assistant",
					content: m.content,
				}));
			try {
				const stream = getClient().messages.stream(
					{
						model: request.model,
						max_tokens: request.maxTokens,
						system: system
							? [
									{
										type: "text",
										text: system,
										cache_control: { type: "ephemeral" },
									},
								]
							: undefined,
						messages,
						output_config: {
							effort: request.reasoning ? "medium" : "low",
							...(request.schema
								? {
										format: {
											type: "json_schema",
											schema: request.schema,
										},
									}
								: {}),
						},
					},
					{ signal },
				);
				stream.on("text", (delta) => onDelta(delta));
				const message = await stream.finalMessage();
				if (message.stop_reason === "refusal") {
					throw new ProviderError("The model declined to respond.", "refusal");
				}
				const text = message.content
					.filter((b): b is Anthropic.TextBlock => b.type === "text")
					.map((b) => b.text)
					.join("");
				return {
					text,
					model: message.model,
					inputTokens:
						message.usage.input_tokens +
						(message.usage.cache_read_input_tokens ?? 0) +
						(message.usage.cache_creation_input_tokens ?? 0),
					outputTokens: message.usage.output_tokens,
				};
			} catch (error) {
				throw toError(error);
			}
		},
	};
};
