// Franchise RPG: local AI bridge. Runs inside the dev server, so it is on the player's own computer. It is the only
// code that talks to AI providers or sees API keys. The game (browser) talks to it on /api/rpg/v1/*.
//
// See docs/rpg/AI_PROVIDER.md.

import type http from "node:http";
import { createAnthropicAdapter } from "./providers/anthropic.ts";
import { createOllamaAdapter } from "./providers/ollama.ts";
import { createOpenAiCompatibleAdapter } from "./providers/openaiCompatible.ts";
import {
	ProviderError,
	type ChatMessage,
	type ProviderAdapter,
} from "./providers/types.ts";
import {
	applyPreset,
	isLocalOrPrivateUrl,
	loadSettings,
	PAID_PROVIDERS,
	PRESETS,
	PROVIDER_IDS,
	PROVIDER_LABELS,
	publicSettings,
	resolveTask,
	sanitizeSettings,
	saveSettings,
	TASKS,
	type AiSettings,
	type AiTask,
	type PresetId,
	type ProviderId,
} from "./settings.ts";

export const getAdapter = (
	settings: AiSettings,
	provider: ProviderId,
): ProviderAdapter => {
	const config = settings.providers[provider];
	if (provider === "ollama") {
		return createOllamaAdapter(config, settings);
	}
	if (provider === "anthropic") {
		return createAnthropicAdapter(config, settings);
	}
	return createOpenAiCompatibleAdapter(config, settings);
};

export const isPaidProvider = (settings: AiSettings, provider: ProviderId) =>
	PAID_PROVIDERS.includes(provider) ||
	(provider === "custom" &&
		!isLocalOrPrivateUrl(settings.providers.custom.baseUrl));

// ---------------------------------------------------------------------------------------------------------------------
// Request queue: local GPUs do one request at a time best, so requests wait their turn

let active = 0;
const waiting: (() => void)[] = [];

const acquire = async (maxConcurrent: number, signal: AbortSignal) => {
	if (active < maxConcurrent) {
		active += 1;
		return;
	}
	await new Promise<void>((resolve, reject) => {
		const onAbort = () => {
			const index = waiting.indexOf(start);
			if (index >= 0) {
				waiting.splice(index, 1);
			}
			reject(new ProviderError("Request cancelled.", "cancelled"));
		};
		const start = () => {
			signal.removeEventListener("abort", onAbort);
			active += 1;
			resolve();
		};
		waiting.push(start);
		signal.addEventListener("abort", onAbort, { once: true });
	});
};

const release = () => {
	active -= 1;
	const next = waiting.shift();
	if (next) {
		next();
	}
};

// ---------------------------------------------------------------------------------------------------------------------
// Stats for the settings page (since the server started)

const stats = {
	requests: 0,
	failures: 0,
	totalMs: 0,
	lastMs: 0,
	inputTokens: 0,
	outputTokens: 0,
	lastInputTokens: 0,
	lastOutputTokens: 0,
	lastModel: "",
	lastError: "",
};

// ---------------------------------------------------------------------------------------------------------------------
// HTTP helpers

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const readJsonBody = (req: http.IncomingMessage) =>
	new Promise<any>((resolve, reject) => {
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
				resolve(
					chunks.length === 0
						? {}
						: JSON.parse(Buffer.concat(chunks).toString("utf8")),
				);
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

const isValidMessages = (x: unknown): x is ChatMessage[] =>
	Array.isArray(x) &&
	x.length > 0 &&
	x.length < 200 &&
	x.every(
		(m) =>
			m &&
			["system", "user", "assistant"].includes(m.role) &&
			typeof m.content === "string",
	);

const debugLog = (settings: AiSettings, label: string, data: unknown) => {
	if (settings.debugLogging) {
		console.log(`[rpg debug] ${label}:`, JSON.stringify(data, null, 2));
	}
};

// ---------------------------------------------------------------------------------------------------------------------
// Endpoint handlers

const providerSummary = (settings: AiSettings) =>
	PROVIDER_IDS.map((id) => ({
		id,
		label: PROVIDER_LABELS[id],
		paid: isPaidProvider(settings, id),
		baseUrl: settings.providers[id].baseUrl,
		isLocal: isLocalOrPrivateUrl(settings.providers[id].baseUrl),
	}));

const handleStatus = async (res: http.ServerResponse) => {
	const settings = loadSettings();
	const { provider, model } = resolveTask(settings, "dialogue");
	const paid = isPaidProvider(settings, provider);
	const base = {
		provider,
		providerLabel: PROVIDER_LABELS[provider],
		model,
		paid,
		contextWindow: settings.contextWindow,
		streaming: settings.streaming,
		queue: { active, waiting: waiting.length },
		stats: {
			...stats,
			avgMs:
				stats.requests > 0 ? Math.round(stats.totalMs / stats.requests) : 0,
		},
	};
	if (paid && !settings.paidProvidersAuthorized) {
		sendJson(res, 200, {
			...base,
			ready: false,
			code: "paid_not_authorized",
			message: `${PROVIDER_LABELS[provider]} costs money per request. Authorize paid AI in AI Settings, or switch to Ollama (free).`,
		});
		return;
	}
	const signal = AbortSignal.timeout(5000);
	const adapter = getAdapter(settings, provider);
	const check = await adapter.check(signal);
	if (!check.ok) {
		sendJson(res, 200, {
			...base,
			ready: false,
			code: "unreachable",
			message: check.message,
		});
		return;
	}
	let modelInstalled: boolean | undefined;
	if (provider === "ollama" || provider === "lmstudio") {
		try {
			const models = await adapter.listModels(signal);
			modelInstalled = models.some(
				(m) => m.name === model || m.name === `${model}:latest`,
			);
		} catch {
			modelInstalled = undefined;
		}
	}
	if (!model) {
		sendJson(res, 200, {
			...base,
			ready: false,
			code: "no_model",
			message: "No model is selected. Pick one in AI Settings.",
		});
		return;
	}
	if (modelInstalled === false) {
		sendJson(res, 200, {
			...base,
			ready: false,
			code: "model_missing",
			message:
				provider === "ollama"
					? `The model "${model}" isn't installed. Open a terminal and run: ollama pull ${model}`
					: `The model "${model}" isn't loaded in ${PROVIDER_LABELS[provider]}.`,
		});
		return;
	}
	sendJson(res, 200, {
		...base,
		ready: true,
		message: check.message,
		loadedModels: check.loadedModels,
	});
};

const handleGetSettings = (res: http.ServerResponse) => {
	const settings = loadSettings();
	sendJson(res, 200, {
		settings: publicSettings(settings),
		presets: PRESETS,
		providers: providerSummary(settings),
		tasks: TASKS,
	});
};

const handlePutSettings = async (
	req: http.IncomingMessage,
	res: http.ServerResponse,
) => {
	const body = await readJsonBody(req);
	let settings = sanitizeSettings(body.settings ?? {}, loadSettings());
	if (["performance", "balanced", "quality", "custom"].includes(body.preset)) {
		settings = applyPreset(settings, body.preset as PresetId);
	}
	saveSettings(settings);
	sendJson(res, 200, {
		settings: publicSettings(settings),
		providers: providerSummary(settings),
	});
};

const handleModels = async (
	res: http.ServerResponse,
	providerParam: string | null,
) => {
	const settings = loadSettings();
	const provider = (PROVIDER_IDS as readonly string[]).includes(
		providerParam ?? "",
	)
		? (providerParam as ProviderId)
		: settings.provider;
	try {
		const models = await getAdapter(settings, provider).listModels(
			AbortSignal.timeout(10_000),
		);
		sendJson(res, 200, { provider, models });
	} catch (error) {
		sendJson(res, 200, {
			provider,
			models: [],
			error: (error as Error).message,
		});
	}
};

// Connection test: reach the server, list models, then time a tiny generation with the selected model
const handleTest = async (
	req: http.IncomingMessage,
	res: http.ServerResponse,
) => {
	const body = await readJsonBody(req);
	const settings = loadSettings();
	const provider = (PROVIDER_IDS as readonly string[]).includes(body.provider)
		? (body.provider as ProviderId)
		: settings.provider;
	const model =
		typeof body.model === "string" && body.model
			? body.model
			: provider === settings.provider
				? settings.model
				: "";
	const adapter = getAdapter(settings, provider);
	const steps: { step: string; ok: boolean; message: string }[] = [];

	const check = await adapter.check(AbortSignal.timeout(5000));
	steps.push({ step: "Server", ok: check.ok, message: check.message });
	if (!check.ok) {
		sendJson(res, 200, { ok: false, steps });
		return;
	}

	if (isPaidProvider(settings, provider) && !settings.paidProvidersAuthorized) {
		steps.push({
			step: "Generation",
			ok: false,
			message:
				"Skipped: this provider is paid and paid AI is not authorized in settings.",
		});
		sendJson(res, 200, { ok: false, steps });
		return;
	}
	if (!model) {
		steps.push({ step: "Model", ok: false, message: "No model selected." });
		sendJson(res, 200, { ok: false, steps });
		return;
	}

	const started = Date.now();
	try {
		const result = await adapter.generate(
			{
				model,
				messages: [
					{
						role: "user",
						content: 'Reply with only this JSON: {"ok": true}',
					},
				],
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
				maxTokens: 50,
				temperature: 0,
				contextWindow: Math.min(settings.contextWindow, 2048),
				reasoning: false,
				stream: false,
				keepAlive: settings.keepAlive,
			},
			() => {},
			AbortSignal.timeout(settings.timeoutMs),
		);
		let parsed = false;
		try {
			parsed = JSON.parse(result.text).ok === true;
		} catch {
			parsed = false;
		}
		steps.push({
			step: "Generation",
			ok: true,
			message: `${model} answered in ${((Date.now() - started) / 1000).toFixed(1)}s${parsed ? " with valid JSON" : ", but not with the requested JSON (this model may struggle with structured replies)"}.`,
		});
		sendJson(res, 200, { ok: true, steps, ms: Date.now() - started });
	} catch (error) {
		steps.push({
			step: "Generation",
			ok: false,
			message: (error as Error).message,
		});
		sendJson(res, 200, { ok: false, steps });
	}
};

// Streams newline-delimited JSON events: {type:"delta",text} ... then {type:"done",...} or {type:"error",...}
const handleGenerate = async (
	req: http.IncomingMessage,
	res: http.ServerResponse,
) => {
	const body = await readJsonBody(req);
	const settings = loadSettings();
	const task: AiTask = (TASKS as readonly string[]).includes(body.task)
		? body.task
		: "dialogue";
	if (!isValidMessages(body.messages)) {
		sendJson(res, 400, { error: "Invalid messages." });
		return;
	}
	const { provider, model } = resolveTask(settings, task);
	if (isPaidProvider(settings, provider) && !settings.paidProvidersAuthorized) {
		sendJson(res, 403, {
			error: `${PROVIDER_LABELS[provider]} costs money per request and paid AI is not authorized. Switch to Ollama or authorize paid AI in AI Settings.`,
			code: "paid_not_authorized",
		});
		return;
	}
	if (!model) {
		sendJson(res, 400, {
			error: "No model selected for this task. Pick one in AI Settings.",
			code: "no_model",
		});
		return;
	}

	// Abort the upstream request if the game cancels (closes the connection) or it takes too long
	const controller = new AbortController();
	res.on("close", () => {
		if (!res.writableFinished) {
			controller.abort();
		}
	});
	const timeout = setTimeout(() => controller.abort(), settings.timeoutMs);

	res.writeHead(200, {
		"Content-Type": "application/x-ndjson",
		"Cache-Control": "no-store",
	});
	const write = (event: unknown) => {
		if (!res.writableEnded) {
			res.write(`${JSON.stringify(event)}\n`);
		}
	};

	const reasoning =
		settings.reasoning === "always" ||
		(settings.reasoning === "complexOnly" && task === "complex");

	const request = {
		model,
		messages: body.messages as ChatMessage[],
		schema:
			body.schema && typeof body.schema === "object" ? body.schema : undefined,
		maxTokens:
			typeof body.maxTokens === "number"
				? Math.min(body.maxTokens, settings.maxResponseTokens)
				: settings.maxResponseTokens,
		temperature: settings.temperature,
		contextWindow: settings.contextWindow,
		reasoning,
		stream: settings.streaming,
		keepAlive: settings.keepAlive,
	};
	debugLog(settings, `request (${task}, ${provider})`, request);

	let queued = false;
	try {
		if (active >= settings.maxConcurrent) {
			queued = true;
			write({ type: "queued", position: waiting.length + 1 });
		}
		await acquire(settings.maxConcurrent, controller.signal);
		if (queued) {
			write({ type: "started" });
		}
		const started = Date.now();
		try {
			const result = await getAdapter(settings, provider).generate(
				request,
				(text) => write({ type: "delta", text }),
				controller.signal,
			);
			const ms = Date.now() - started;
			stats.requests += 1;
			stats.totalMs += ms;
			stats.lastMs = ms;
			stats.inputTokens += result.inputTokens ?? 0;
			stats.outputTokens += result.outputTokens ?? 0;
			stats.lastInputTokens = result.inputTokens ?? 0;
			stats.lastOutputTokens = result.outputTokens ?? 0;
			stats.lastModel = result.model;
			debugLog(settings, "response", { ms, text: result.text });
			write({
				type: "done",
				text: result.text,
				model: result.model,
				provider,
				inputTokens: result.inputTokens,
				outputTokens: result.outputTokens,
				ms,
			});
		} finally {
			release();
		}
	} catch (error) {
		const err =
			error instanceof ProviderError
				? error
				: new ProviderError((error as Error).message);
		if (controller.signal.aborted && err.code !== "cancelled") {
			err.message = res.destroyed
				? "Request cancelled."
				: `The AI took longer than ${Math.round(settings.timeoutMs / 1000)}s and was stopped. Try again, or raise the timeout in AI Settings.`;
		}
		stats.failures += 1;
		stats.lastError = err.message;
		console.log(`[rpg] ${err.message}`);
		write({ type: "error", message: err.message, code: err.code });
	} finally {
		clearTimeout(timeout);
		res.end();
	}
};

export const RPG_API_PREFIX = "/api/rpg/";

// Returns true if the request was handled
export const handleRpgRequest = async (
	req: http.IncomingMessage,
	res: http.ServerResponse,
	url: URL,
) => {
	const pathname = url.pathname;
	if (!pathname.startsWith(RPG_API_PREFIX)) {
		return false;
	}

	// Only the person at this computer may use the bridge, even if the game server is exposed with --host
	if (!isLoopback(req.socket.remoteAddress)) {
		sendJson(res, 403, { error: "The AI bridge only accepts local requests." });
		return true;
	}

	// A custom header means browsers won't send this cross-origin without a CORS preflight, which this server never
	// approves, so other websites can't use the bridge
	if (req.headers["x-rpg-client"] !== "1") {
		sendJson(res, 403, { error: "Missing client header." });
		return true;
	}

	try {
		if (pathname === "/api/rpg/v1/status" && req.method === "GET") {
			await handleStatus(res);
		} else if (pathname === "/api/rpg/v1/settings" && req.method === "GET") {
			handleGetSettings(res);
		} else if (pathname === "/api/rpg/v1/settings" && req.method === "PUT") {
			await handlePutSettings(req, res);
		} else if (pathname === "/api/rpg/v1/models" && req.method === "GET") {
			await handleModels(res, url.searchParams.get("provider"));
		} else if (pathname === "/api/rpg/v1/test" && req.method === "POST") {
			await handleTest(req, res);
		} else if (pathname === "/api/rpg/v1/generate" && req.method === "POST") {
			await handleGenerate(req, res);
		} else {
			sendJson(res, 404, { error: "Unknown RPG API endpoint." });
		}
	} catch (error) {
		console.log(`[rpg] ${(error as Error).message}`);
		if (!res.headersSent) {
			sendJson(res, 500, { error: (error as Error).message });
		} else {
			res.end();
		}
	}
	return true;
};
