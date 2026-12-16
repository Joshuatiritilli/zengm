// Native Ollama adapter (https://github.com/ollama/ollama/blob/main/docs/api.md). No API key needed.
import {
	connectionError,
	ProviderError,
	readLines,
	type AdapterFactory,
} from "./types.ts";

export const createOllamaAdapter: AdapterFactory = (config) => {
	const base = config.baseUrl.replace(/\/+$/, "");

	const getJson = async (path: string, signal: AbortSignal) => {
		let response;
		try {
			response = await fetch(`${base}${path}`, { signal });
		} catch (error) {
			throw connectionError(base, "Ollama", error);
		}
		if (!response.ok) {
			throw new ProviderError(
				`Ollama returned status ${response.status} for ${path}.`,
			);
		}
		return response.json() as Promise<any>;
	};

	return {
		async check(signal) {
			try {
				const version = await getJson("/api/version", signal);
				let loadedModels: string[] = [];
				try {
					const ps = await getJson("/api/ps", signal);
					loadedModels = (ps.models ?? []).map((m: any) => m.name);
				} catch {
					// Older Ollama versions may not have /api/ps
				}
				return {
					ok: true,
					message: `Ollama ${version.version ?? ""} is running.`.replace(
						"  ",
						" ",
					),
					version: version.version,
					loadedModels,
				};
			} catch {
				return {
					ok: false,
					message: `Ollama isn't reachable at ${base}. Start the Ollama app (or run "ollama serve"), then try again.`,
				};
			}
		},

		async listModels(signal) {
			const tags = await getJson("/api/tags", signal);
			return (tags.models ?? []).map((m: any) => ({
				name: m.name,
				sizeBytes: m.size,
				parameterSize: m.details?.parameter_size,
				quantization: m.details?.quantization_level,
			}));
		},

		async generate(request, onDelta, signal) {
			let response;
			try {
				response = await fetch(`${base}/api/chat`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					signal,
					body: JSON.stringify({
						model: request.model,
						messages: request.messages,
						stream: request.stream,
						// A JSON schema constrains the output to valid JSON matching it
						format: request.schema ?? undefined,
						// Reasoning ("thinking") only for models that support it; routine dialogue runs without it
						think: request.reasoning,
						keep_alive: request.keepAlive,
						options: {
							num_ctx: request.contextWindow,
							num_predict: request.maxTokens,
							temperature: request.temperature,
						},
					}),
				});
			} catch (error) {
				throw connectionError(base, "Ollama", error);
			}

			if (!response.ok) {
				let detail = "";
				try {
					detail = ((await response.json()) as any).error ?? "";
				} catch {
					// ignore
				}
				if (response.status === 404 || /not found/i.test(detail)) {
					throw new ProviderError(
						`The model "${request.model}" isn't installed in Ollama. Install it with: ollama pull ${request.model}`,
						"model_missing",
					);
				}
				if (/think/i.test(detail) && request.reasoning) {
					// Model doesn't support reasoning; retry once without it
					return this.generate(
						{ ...request, reasoning: false },
						onDelta,
						signal,
					);
				}
				throw new ProviderError(
					`Ollama error (${response.status}): ${detail || response.statusText}`,
				);
			}

			let text = "";
			let inputTokens: number | undefined;
			let outputTokens: number | undefined;

			if (!request.stream) {
				const json: any = await response.json();
				text = json.message?.content ?? "";
				onDelta(text);
				return {
					text,
					model: request.model,
					inputTokens: json.prompt_eval_count,
					outputTokens: json.eval_count,
				};
			}

			try {
				for await (const line of readLines(response.body!)) {
					const chunk = JSON.parse(line);
					if (chunk.error) {
						throw new ProviderError(`Ollama error: ${chunk.error}`);
					}
					const delta = chunk.message?.content ?? "";
					if (delta) {
						text += delta;
						onDelta(delta);
					}
					if (chunk.done) {
						inputTokens = chunk.prompt_eval_count;
						outputTokens = chunk.eval_count;
					}
				}
			} catch (error) {
				if (error instanceof ProviderError) {
					throw error;
				}
				throw connectionError(base, "Ollama", error);
			}

			return { text, model: request.model, inputTokens, outputTokens };
		},
	};
};
