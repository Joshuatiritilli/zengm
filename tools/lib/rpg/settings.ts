// Franchise RPG: AI settings, stored in a local file next to the game (gitignored). API keys never leave this
// process: the browser can set them but only ever sees whether one is saved.
//
// See docs/rpg/AI_PROVIDER.md.

import fs from "node:fs";
import path from "node:path";

export const PROVIDER_IDS = [
	"ollama",
	"lmstudio",
	"openai",
	"gemini",
	"groq",
	"openrouter",
	"custom",
	"anthropic",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

// Providers that cost money per request. They can only be used after the player explicitly authorizes paid usage.
export const PAID_PROVIDERS: readonly ProviderId[] = [
	"openai",
	"gemini",
	"groq",
	"openrouter",
	"anthropic",
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
	ollama: "Ollama (local, free)",
	lmstudio: "LM Studio (local, free)",
	openai: "OpenAI (paid)",
	gemini: "Google Gemini (paid)",
	groq: "Groq (paid)",
	openrouter: "OpenRouter (paid)",
	custom: "Custom OpenAI-compatible endpoint",
	anthropic: "Anthropic (paid)",
};

export type ProviderConfig = {
	baseUrl: string;
	apiKey?: string;
	// How to ask OpenAI-compatible servers for JSON. "schema" is best; some servers only support "object" or nothing.
	jsonMode?: "schema" | "object" | "none";
};

export const TASKS = ["dialogue", "complex", "summary"] as const;
export type AiTask = (typeof TASKS)[number];

export type TaskAssignment = {
	provider?: ProviderId;
	model?: string;
};

export type ReasoningSetting = "off" | "complexOnly" | "always";
export type PresetId = "performance" | "balanced" | "quality" | "custom";

export type AiSettings = {
	version: 1;
	preset: PresetId;
	provider: ProviderId;
	model: string;
	tasks: Partial<Record<AiTask, TaskAssignment>>;
	contextWindow: number;
	maxResponseTokens: number;
	temperature: number;
	reasoning: ReasoningSetting;
	streaming: boolean;
	timeoutMs: number;
	maxConcurrent: number;
	maxRetries: number;
	keepAlive: string;
	narrativeFrequency: "low" | "normal" | "high";
	debugLogging: boolean;
	paidProvidersAuthorized: boolean;
	providers: Record<ProviderId, ProviderConfig>;
};

type PresetValues = Pick<
	AiSettings,
	| "model"
	| "contextWindow"
	| "maxResponseTokens"
	| "reasoning"
	| "maxConcurrent"
	| "temperature"
>;

// Tuned for local Ollama models. Balanced is the default for a laptop with 8 GB of VRAM: qwen3:8b at 4-bit
// quantization is about 5.2 GB of weights, and a 4096-token context adds roughly 0.6 GB, leaving headroom for the
// operating system, the browser and the game.
export const PRESETS: Record<Exclude<PresetId, "custom">, PresetValues> = {
	performance: {
		model: "qwen3:4b",
		contextWindow: 3072,
		maxResponseTokens: 400,
		reasoning: "off",
		maxConcurrent: 1,
		temperature: 0.7,
	},
	balanced: {
		model: "qwen3:8b",
		contextWindow: 4096,
		maxResponseTokens: 600,
		reasoning: "complexOnly",
		maxConcurrent: 1,
		temperature: 0.7,
	},
	quality: {
		model: "qwen3:14b",
		contextWindow: 8192,
		maxResponseTokens: 1000,
		reasoning: "complexOnly",
		maxConcurrent: 1,
		temperature: 0.7,
	},
};

export const DEFAULT_SETTINGS: AiSettings = {
	version: 1,
	preset: "balanced",
	provider: "ollama",
	...PRESETS.balanced,
	tasks: {},
	streaming: true,
	timeoutMs: 180_000,
	maxRetries: 2,
	keepAlive: "10m",
	narrativeFrequency: "normal",
	debugLogging: false,
	paidProvidersAuthorized: false,
	providers: {
		ollama: { baseUrl: "http://localhost:11434" },
		lmstudio: { baseUrl: "http://localhost:1234/v1", jsonMode: "schema" },
		openai: { baseUrl: "https://api.openai.com/v1", jsonMode: "schema" },
		gemini: {
			baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
			jsonMode: "schema",
		},
		groq: { baseUrl: "https://api.groq.com/openai/v1", jsonMode: "object" },
		openrouter: { baseUrl: "https://openrouter.ai/api/v1", jsonMode: "schema" },
		custom: { baseUrl: "", jsonMode: "schema" },
		anthropic: { baseUrl: "https://api.anthropic.com" },
	},
};

const SETTINGS_FILE = path.resolve(".rpg-ai-settings.json");
const ENV_FILE = path.resolve(".env.rpg");

// Legacy Phase 1 config: an Anthropic key in .env.rpg is still picked up, but never switches the provider by itself
const readEnvFile = () => {
	const values: Record<string, string> = {};
	if (!fs.existsSync(ENV_FILE)) {
		return values;
	}
	for (const rawLine of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
		const line = rawLine.trim();
		const index = line.indexOf("=");
		if (line === "" || line.startsWith("#") || index < 0) {
			continue;
		}
		values[line.slice(0, index).trim()] = line
			.slice(index + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
	}
	return values;
};

const clampInt = (x: unknown, min: number, max: number, fallback: number) => {
	const n = typeof x === "number" ? x : Number.parseInt(String(x));
	return Number.isFinite(n)
		? Math.round(Math.min(max, Math.max(min, n)))
		: fallback;
};

const clampFloat = (x: unknown, min: number, max: number, fallback: number) => {
	const n = typeof x === "number" ? x : Number.parseFloat(String(x));
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const isProvider = (x: unknown): x is ProviderId =>
	typeof x === "string" && (PROVIDER_IDS as readonly string[]).includes(x);

// Turn untrusted input (file or browser) into valid settings, falling back to defaults field by field
export const sanitizeSettings = (
	input: any,
	base: AiSettings = DEFAULT_SETTINGS,
): AiSettings => {
	const s: AiSettings = structuredClone(base);
	if (!input || typeof input !== "object") {
		return s;
	}
	if (["performance", "balanced", "quality", "custom"].includes(input.preset)) {
		s.preset = input.preset;
	}
	if (isProvider(input.provider)) {
		s.provider = input.provider;
	}
	if (typeof input.model === "string" && input.model.trim() !== "") {
		s.model = input.model.trim().slice(0, 200);
	}
	if (input.tasks && typeof input.tasks === "object") {
		s.tasks = {};
		for (const task of TASKS) {
			const t = input.tasks[task];
			if (t && typeof t === "object") {
				const assignment: TaskAssignment = {};
				if (isProvider(t.provider)) {
					assignment.provider = t.provider;
				}
				if (typeof t.model === "string" && t.model.trim() !== "") {
					assignment.model = t.model.trim().slice(0, 200);
				}
				if (assignment.provider || assignment.model) {
					s.tasks[task] = assignment;
				}
			}
		}
	}
	s.contextWindow = clampInt(
		input.contextWindow,
		1024,
		262_144,
		s.contextWindow,
	);
	s.maxResponseTokens = clampInt(
		input.maxResponseTokens,
		100,
		32_000,
		s.maxResponseTokens,
	);
	s.temperature = clampFloat(input.temperature, 0, 2, s.temperature);
	if (["off", "complexOnly", "always"].includes(input.reasoning)) {
		s.reasoning = input.reasoning;
	}
	if (typeof input.streaming === "boolean") {
		s.streaming = input.streaming;
	}
	s.timeoutMs = clampInt(input.timeoutMs, 5000, 1_800_000, s.timeoutMs);
	s.maxConcurrent = clampInt(input.maxConcurrent, 1, 8, s.maxConcurrent);
	s.maxRetries = clampInt(input.maxRetries, 0, 5, s.maxRetries);
	if (
		typeof input.keepAlive === "string" &&
		/^-?\d+[hms]?$/.test(input.keepAlive)
	) {
		s.keepAlive = input.keepAlive;
	}
	if (["low", "normal", "high"].includes(input.narrativeFrequency)) {
		s.narrativeFrequency = input.narrativeFrequency;
	}
	if (typeof input.debugLogging === "boolean") {
		s.debugLogging = input.debugLogging;
	}
	if (typeof input.paidProvidersAuthorized === "boolean") {
		s.paidProvidersAuthorized = input.paidProvidersAuthorized;
	}
	if (input.providers && typeof input.providers === "object") {
		for (const id of PROVIDER_IDS) {
			const p = input.providers[id];
			if (!p || typeof p !== "object") {
				continue;
			}
			if (typeof p.baseUrl === "string") {
				const url = p.baseUrl.trim().replace(/\/+$/, "");
				if (url === "" || /^https?:\/\/\S+$/i.test(url)) {
					s.providers[id].baseUrl = url;
				}
			}
			if (["schema", "object", "none"].includes(p.jsonMode)) {
				s.providers[id].jsonMode = p.jsonMode;
			}
			// Keys: a string sets it, null removes it, anything else keeps the current one
			if (typeof p.apiKey === "string" && p.apiKey.trim() !== "") {
				s.providers[id].apiKey = p.apiKey.trim();
			} else if (p.apiKey === null) {
				delete s.providers[id].apiKey;
			}
		}
	}
	return s;
};

export const loadSettings = (): AiSettings => {
	let settings = DEFAULT_SETTINGS;
	if (fs.existsSync(SETTINGS_FILE)) {
		try {
			settings = sanitizeSettings(
				JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")),
			);
		} catch (error) {
			console.log(
				`[rpg] Could not read ${SETTINGS_FILE}, using defaults: ${(error as Error).message}`,
			);
			settings = structuredClone(DEFAULT_SETTINGS);
		}
	} else {
		settings = structuredClone(DEFAULT_SETTINGS);
	}

	const env = { ...readEnvFile(), ...process.env };
	if (!settings.providers.anthropic.apiKey && env.ANTHROPIC_API_KEY) {
		settings.providers.anthropic.apiKey = env.ANTHROPIC_API_KEY;
	}
	if (env.RPG_OLLAMA_URL) {
		settings.providers.ollama.baseUrl = env.RPG_OLLAMA_URL;
	}
	return settings;
};

export const saveSettings = (settings: AiSettings) => {
	fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(settings, null, "\t")}\n`, {
		mode: 0o600,
	});
};

// What the browser may see: everything except key values
export const publicSettings = (settings: AiSettings) => ({
	...settings,
	providers: Object.fromEntries(
		PROVIDER_IDS.map((id) => {
			const { apiKey, ...rest } = settings.providers[id];
			return [id, { ...rest, hasApiKey: !!apiKey }];
		}),
	),
});

export const applyPreset = (
	settings: AiSettings,
	preset: PresetId,
): AiSettings => {
	if (preset === "custom") {
		return { ...settings, preset };
	}
	return { ...settings, ...PRESETS[preset], preset };
};

export const resolveTask = (settings: AiSettings, task: AiTask) => {
	const assignment = settings.tasks[task] ?? {};
	const provider = assignment.provider ?? settings.provider;
	const model =
		assignment.model ??
		(assignment.provider && assignment.provider !== settings.provider
			? ""
			: settings.model);
	return { provider, model };
};

// Is this URL's host on this computer or a private network? Used to warn before talking to a public server.
export const isLocalOrPrivateUrl = (url: string) => {
	let host: string;
	try {
		host = new URL(url).hostname.replace(/^\[|]$/g, "");
	} catch {
		return false;
	}
	if (host === "localhost" || host === "::1" || host.endsWith(".local")) {
		return true;
	}
	const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
	if (!m) {
		return /^f[cd][\da-f]{2}:/i.test(host) || /^fe80:/i.test(host);
	}
	const [a, b] = [Number(m[1]), Number(m[2])];
	return (
		a === 127 ||
		a === 10 ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 100 && b >= 64 && b <= 127)
	);
};
