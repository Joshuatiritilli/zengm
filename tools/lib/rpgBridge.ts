// Franchise RPG: local AI bridge.
//
// The game runs entirely in the browser, so it cannot hold an API key safely. This module runs inside the local dev
// server (tools/lib/server.ts) and is the only place that ever sees the key. The browser worker sends provider-neutral
// requests to /api/rpg/v1/*, and this bridge forwards them to the configured language model provider.
//
// See docs/rpg/AI_PROVIDER.md for the full design.

import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import Anthropic from "@anthropic-ai/sdk";

export type RpgBridgeConfig = {
	provider: "anthropic" | "none";
	model: string;
	effort: "low" | "medium" | "high" | "xhigh" | "max";
	maxTokens: number;
	apiKey: string | undefined;
	baseURL: string | undefined;
};

const CONFIG_FILE = path.resolve(".env.rpg");

// Minimal KEY=VALUE parser for .env.rpg (gitignored). Environment variables win over the file.
const readConfigFile = () => {
	const values: Record<string, string> = {};
	if (!fs.existsSync(CONFIG_FILE)) {
		return values;
	}
	const text = fs.readFileSync(CONFIG_FILE, "utf8");
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line === "" || line.startsWith("#")) {
			continue;
		}
		const index = line.indexOf("=");
		if (index < 0) {
			continue;
		}
		const key = line.slice(0, index).trim();
		let value = line.slice(index + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		values[key] = value;
	}
	return values;
};

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export const loadRpgBridgeConfig = (): RpgBridgeConfig => {
	const file = readConfigFile();
	const get = (key: string) => process.env[key] ?? file[key];

	const apiKey = get("ANTHROPIC_API_KEY") || undefined;
	const providerSetting = get("RPG_PROVIDER") ?? "anthropic";
	const effortSetting = get("RPG_EFFORT") ?? "medium";
	const maxTokens = Number.parseInt(get("RPG_MAX_TOKENS") ?? "16000");

	return {
		provider:
			providerSetting === "anthropic" && apiKey !== undefined
				? "anthropic"
				: "none",
		model: get("RPG_MODEL") ?? "claude-opus-5-5",
		effort: (EFFORTS as readonly string[]).includes(effortSetting)
			? (effortSetting as RpgBridgeConfig["effort"])
			: "medium",
		maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : 16000,
		apiKey,
		baseURL: get("ANTHROPIC_BASE_URL") || undefined,
	};
};

// Provider-neutral request sent by the game. The message/content-block format follows the Anthropic Messages API,
// which is the game's canonical conversation format. Other providers would translate to and from it here.
export type RpgChatRequest = {
	system: string[];
	messages: Anthropic.MessageParam[];
	tools: Anthropic.Tool[];
	outputSchema?: Record<string, unknown>;
};

export type RpgChatResponse = {
	content: Anthropic.ContentBlock[];
	stopReason: string | null;
	model: string;
	usage: {
		inputTokens: number;
		outputTokens: number;
		cacheReadInputTokens: number;
		cacheCreationInputTokens: number;
	};
};

export interface RpgProvider {
	chat(request: RpgChatRequest): Promise<RpgChatResponse>;
}

class AnthropicProvider implements RpgProvider {
	private client: Anthropic;
	private config: RpgBridgeConfig;

	constructor(config: RpgBridgeConfig) {
		this.config = config;
		this.client = new Anthropic({
			apiKey: config.apiKey,
			baseURL: config.baseURL,
		});
	}

	async chat(request: RpgChatRequest): Promise<RpgChatResponse> {
		const system: Anthropic.TextBlockParam[] = request.system.map((text) => ({
			type: "text",
			text,
		}));
		// Cache the stable part of the prompt (character + rules), which is always the first block
		if (system[0]) {
			system[0].cache_control = { type: "ephemeral" };
		}

		// Server-side fallbacks: if the model declines a request, the API retries it on a fallback model in the same call.
		// Non-streaming is fine here because max_tokens is modest and the game waits for the complete reply anyway.
		const message = await this.client.beta.messages.create({
			betas: ["server-side-fallback-2026-07-01"],
			fallbacks: "default",
			model: this.config.model,
			max_tokens: this.config.maxTokens,
			system,
			messages: request.messages,
			tools: request.tools,
			thinking: { type: "adaptive" },
			output_config: {
				effort: this.config.effort,
				...(request.outputSchema
					? {
							format: {
								type: "json_schema",
								schema: request.outputSchema,
							},
						}
					: {}),
			},
		});

		return {
			content: message.content as unknown as Anthropic.ContentBlock[],
			stopReason: message.stop_reason,
			model: message.model,
			usage: {
				inputTokens: message.usage.input_tokens,
				outputTokens: message.usage.output_tokens,
				cacheReadInputTokens: message.usage.cache_read_input_tokens ?? 0,
				cacheCreationInputTokens:
					message.usage.cache_creation_input_tokens ?? 0,
			},
		};
	}
}

const getProvider = (config: RpgBridgeConfig): RpgProvider | undefined => {
	if (config.provider === "anthropic") {
		return new AnthropicProvider(config);
	}
	return undefined;
};

const MAX_BODY_BYTES = 5 * 1024 * 1024;

const readJsonBody = (req: http.IncomingMessage) =>
	new Promise<unknown>((resolve, reject) => {
		let size = 0;
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				reject(new Error("Request too large"));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => {
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
			} catch (error) {
				reject(error);
			}
		});
		req.on("error", reject);
	});

const sendJson = (res: http.ServerResponse, status: number, body: unknown) => {
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(body));
};

const isLoopback = (address: string | undefined) =>
	address === "127.0.0.1" ||
	address === "::1" ||
	address === "::ffff:127.0.0.1";

const isValidChatRequest = (body: any): body is RpgChatRequest =>
	body !== null &&
	typeof body === "object" &&
	Array.isArray(body.system) &&
	body.system.every((s: unknown) => typeof s === "string") &&
	Array.isArray(body.messages) &&
	Array.isArray(body.tools);

export const RPG_API_PREFIX = "/api/rpg/";

// Returns true if the request was handled
export const handleRpgRequest = async (
	req: http.IncomingMessage,
	res: http.ServerResponse,
	pathname: string,
) => {
	if (!pathname.startsWith(RPG_API_PREFIX)) {
		return false;
	}

	// The key must only ever be usable by the person sitting at this computer
	if (!isLoopback(req.socket.remoteAddress)) {
		sendJson(res, 403, { error: "The AI bridge only accepts local requests." });
		return true;
	}

	// Requiring a custom header means a browser will refuse to send this cross-origin without a CORS preflight, which
	// this server never approves. That stops other websites from spending the API key through this endpoint.
	if (req.headers["x-rpg-client"] !== "1") {
		sendJson(res, 403, { error: "Missing client header." });
		return true;
	}

	// Re-read config on every request, so editing .env.rpg doesn't need a server restart
	const config = loadRpgBridgeConfig();

	if (pathname === "/api/rpg/v1/status" && req.method === "GET") {
		sendJson(res, 200, {
			configured: config.provider !== "none",
			provider: config.provider,
			model: config.model,
			effort: config.effort,
		});
		return true;
	}

	if (pathname === "/api/rpg/v1/chat" && req.method === "POST") {
		const provider = getProvider(config);
		if (!provider) {
			sendJson(res, 503, {
				error:
					"No AI provider is configured. Add ANTHROPIC_API_KEY to .env.rpg in the project folder and try again.",
				code: "not_configured",
			});
			return true;
		}

		let body;
		try {
			body = await readJsonBody(req);
		} catch {
			sendJson(res, 400, { error: "Invalid JSON body." });
			return true;
		}
		if (!isValidChatRequest(body)) {
			sendJson(res, 400, { error: "Invalid chat request." });
			return true;
		}

		try {
			const response = await provider.chat(body);
			sendJson(res, 200, response);
		} catch (error) {
			let status = 502;
			let message = "The AI provider request failed.";
			if (error instanceof Anthropic.AuthenticationError) {
				status = 401;
				message = "The API key was rejected by the AI provider.";
			} else if (error instanceof Anthropic.RateLimitError) {
				status = 429;
				message = "The AI provider is rate limiting requests. Try again soon.";
			} else if (error instanceof Anthropic.BadRequestError) {
				status = 400;
				message = `The AI provider rejected the request: ${error.message}`;
			} else if (error instanceof Anthropic.APIError) {
				message = `AI provider error: ${error.message}`;
			} else if (error instanceof Error) {
				message = error.message;
			}
			console.log(`[rpg] ${message}`);
			sendJson(res, status, { error: message });
		}
		return true;
	}

	sendJson(res, 404, { error: "Unknown RPG API endpoint." });
	return true;
};
