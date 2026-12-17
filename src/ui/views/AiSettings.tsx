// Franchise RPG: AI Settings. Talks directly to the local AI bridge in the dev server (tools/lib/rpg/bridge.ts).
// API keys can be entered here but are never sent back to the browser; the page only learns whether one is saved.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import useTitleBar from "../hooks/useTitleBar.tsx";
import type { RpgAiStatus } from "../../common/rpgTypes.ts";

const HEADERS = { "Content-Type": "application/json", "X-RPG-Client": "1" };

const api = async (path: string, init?: { method?: string; body?: string }) => {
	const response = await fetch(`/api/rpg/v1/${path}`, {
		...init,
		headers: HEADERS,
	});
	const json = await response.json();
	if (!response.ok) {
		throw new Error(json.error ?? `Request failed (${response.status})`);
	}
	return json;
};

type ProviderInfo = {
	id: string;
	label: string;
	paid: boolean;
	baseUrl: string;
	isLocal: boolean;
};

type Settings = {
	preset: string;
	provider: string;
	model: string;
	tasks: Record<string, { provider?: string; model?: string } | undefined>;
	contextWindow: number;
	maxResponseTokens: number;
	temperature: number;
	reasoning: "off" | "complexOnly" | "always";
	streaming: boolean;
	timeoutMs: number;
	maxConcurrent: number;
	maxRetries: number;
	keepAlive: string;
	narrativeFrequency: "low" | "normal" | "high";
	debugLogging: boolean;
	paidProvidersAuthorized: boolean;
	providers: Record<
		string,
		{ baseUrl: string; hasApiKey: boolean; jsonMode?: string }
	>;
};

type Model = { name: string; sizeBytes?: number; parameterSize?: string };

type TestResult = {
	ok: boolean;
	steps: { step: string; ok: boolean; message: string }[];
};

const LOCAL_PROVIDERS = new Set(["ollama", "lmstudio"]);

const PRESET_INFO: Record<string, { title: string; text: string }> = {
	performance: {
		title: "Performance",
		text: "qwen3:4b, 3K context. Fastest, lightest (about 3 GB of video memory). Simpler conversations.",
	},
	balanced: {
		title: "Balanced",
		text: "qwen3:8b, 4K context. Recommended for an 8 GB graphics card (about 6 GB used).",
	},
	quality: {
		title: "Quality",
		text: "qwen3:14b, 8K context. Better writing and memory, needs about 11 GB or will run partly on the CPU (slow).",
	},
	custom: {
		title: "Custom",
		text: "Your own combination of the settings below.",
	},
};

const TASK_LABELS: Record<string, string> = {
	dialogue: "Everyday conversations",
	complex: "Complex decisions (reasoning allowed)",
	summary: "Summaries of long conversations",
};

const formatSize = (bytes?: number) =>
	bytes ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : "";

const Row = ({
	label,
	help,
	children,
}: {
	label: string;
	help?: ReactNode;
	children: ReactNode;
}) => (
	<div className="row mb-3">
		<label className="col-sm-4 col-form-label">{label}</label>
		<div className="col-sm-8">
			{children}
			{help ? <div className="form-text">{help}</div> : null}
		</div>
	</div>
);

const AiSettings = () => {
	useTitleBar({ title: "AI Settings" });

	const [settings, setSettings] = useState<Settings | undefined>();
	const [providers, setProviders] = useState<ProviderInfo[]>([]);
	const [status, setStatus] = useState<RpgAiStatus | undefined>();
	const [models, setModels] = useState<Model[]>([]);
	const [modelsError, setModelsError] = useState<string | undefined>();
	const [apiKey, setApiKey] = useState("");
	const [dirty, setDirty] = useState(false);
	const [saving, setSaving] = useState(false);
	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<TestResult | undefined>();
	const [error, setError] = useState<string | undefined>();
	const [notice, setNotice] = useState<string | undefined>();

	const loadStatus = useCallback(async () => {
		try {
			setStatus({ reachable: true, ...(await api("status")) });
		} catch {
			setStatus({
				reachable: false,
				ready: false,
				message:
					"Can't reach the game's local AI service. Start the game with `node --run dev`.",
			});
		}
	}, []);

	const loadModels = useCallback(async (provider: string) => {
		setModelsError(undefined);
		try {
			const json = await api(`models?provider=${provider}`);
			setModels(json.models ?? []);
			setModelsError(json.error);
		} catch (error_) {
			setModels([]);
			setModelsError((error_ as Error).message);
		}
	}, []);

	const load = useCallback(async () => {
		try {
			const json = await api("settings");
			setSettings(json.settings);
			setProviders(json.providers);
			setDirty(false);
			setError(undefined);
			await Promise.all([loadStatus(), loadModels(json.settings.provider)]);
		} catch (error_) {
			setError(
				`The AI settings service isn't available (${(error_ as Error).message}). AI settings only work when the game is started with \`node --run dev\`.`,
			);
		}
	}, [loadModels, loadStatus]);

	useEffect(() => {
		load();
	}, [load]);

	if (error && !settings) {
		return <div className="alert alert-warning">{error}</div>;
	}
	if (!settings) {
		return <p>Loading...</p>;
	}

	const provider = providers.find((p) => p.id === settings.provider);
	const providerConfig = settings.providers[settings.provider]!;
	const isLocalProvider = LOCAL_PROVIDERS.has(settings.provider);

	const update = (changes: Partial<Settings>, keepPreset = false) => {
		setSettings({
			...settings,
			...changes,
			preset: keepPreset ? settings.preset : "custom",
		});
		setDirty(true);
		setNotice(undefined);
	};

	const updateProvider = (changes: Partial<Settings["providers"][string]>) => {
		setSettings({
			...settings,
			providers: {
				...settings.providers,
				[settings.provider]: { ...providerConfig, ...changes },
			},
		});
		setDirty(true);
		setNotice(undefined);
	};

	const save = async (extra?: { preset?: string; apiKey?: string | null }) => {
		setSaving(true);
		setError(undefined);
		try {
			const body: any = {
				settings: {
					...settings,
					providers: {
						[settings.provider]: {
							baseUrl: providerConfig.baseUrl,
							jsonMode: providerConfig.jsonMode,
							...(extra?.apiKey !== undefined
								? { apiKey: extra.apiKey }
								: apiKey.trim() !== ""
									? { apiKey: apiKey.trim() }
									: {}),
						},
					},
				},
				preset: extra?.preset,
			};
			const json = await api("settings", {
				method: "PUT",
				body: JSON.stringify(body),
			});
			setSettings(json.settings);
			setProviders(json.providers);
			setApiKey("");
			setDirty(false);
			setTestResult(undefined);
			setNotice("Saved.");
			await Promise.all([loadStatus(), loadModels(json.settings.provider)]);
		} catch (error_) {
			setError((error_ as Error).message);
		} finally {
			setSaving(false);
		}
	};

	const test = async () => {
		setTesting(true);
		setTestResult(undefined);
		try {
			setTestResult(
				await api("test", {
					method: "POST",
					body: JSON.stringify({}),
				}),
			);
		} catch (error_) {
			setTestResult({
				ok: false,
				steps: [
					{ step: "Service", ok: false, message: (error_ as Error).message },
				],
			});
		} finally {
			setTesting(false);
			loadStatus();
		}
	};

	const modelInstalled = models.some(
		(m) => m.name === settings.model || m.name === `${settings.model}:latest`,
	);

	return (
		<div style={{ maxWidth: 900 }}>
			<p>
				Characters in the Executive Office are played by an AI model. By default
				it runs on your own computer through{" "}
				<a href="https://ollama.com" target="_blank" rel="noopener noreferrer">
					Ollama
				</a>
				, which is free. Paid online services are optional and are never used
				unless you choose one and authorize it below.
			</p>

			{/* Status */}
			<div
				className={`alert ${status?.ready ? "alert-success" : "alert-warning"}`}
			>
				<div className="d-flex align-items-start gap-2">
					<div className="flex-grow-1">
						<div className="fw-bold">
							{status?.ready ? "Connected" : "Not ready"}
							{status?.model ? `: ${status.model}` : ""}
							{status?.providerLabel ? ` on ${status.providerLabel}` : ""}
						</div>
						<div>{status?.message}</div>
						{status?.stats ? (
							<div className="small mt-1">
								This session: {status.stats.requests} requests,{" "}
								{status.stats.failures} failed, average{" "}
								{(status.stats.avgMs / 1000).toFixed(1)}s, last{" "}
								{(status.stats.lastMs / 1000).toFixed(1)}s. Tokens:{" "}
								{status.stats.inputTokens.toLocaleString()} in,{" "}
								{status.stats.outputTokens.toLocaleString()} out (last request{" "}
								{status.stats.lastInputTokens.toLocaleString()} in). Queue:{" "}
								{status.queue?.active ?? 0} running,{" "}
								{status.queue?.waiting ?? 0} waiting.
								{status.stats.lastError
									? ` Last error: ${status.stats.lastError}`
									: ""}
							</div>
						) : null}
					</div>
					<div className="d-flex flex-column gap-1">
						<button
							className="btn btn-sm btn-primary text-nowrap"
							onClick={test}
							disabled={testing || dirty}
							title={dirty ? "Save your changes first" : undefined}
						>
							{testing ? "Testing..." : "Test connection"}
						</button>
						<button
							className="btn btn-sm btn-secondary"
							onClick={() => loadStatus()}
						>
							Refresh
						</button>
					</div>
				</div>
				{testResult ? (
					<ul className="mb-0 mt-2 small">
						{testResult.steps.map((s, i) => (
							<li key={i}>
								{s.ok ? "OK" : "Failed"}: {s.step}. {s.message}
							</li>
						))}
					</ul>
				) : null}
			</div>

			{/* Presets */}
			<h2>Presets</h2>
			<div className="row g-2 mb-4">
				{["performance", "balanced", "quality", "custom"].map((id) => (
					<div className="col-sm-6 col-lg-3" key={id}>
						<button
							className={`btn w-100 h-100 text-start ${settings.preset === id ? "btn-primary" : "btn-outline-secondary"}`}
							onClick={() =>
								id === "custom" ? update({}) : save({ preset: id })
							}
							disabled={saving}
						>
							<div className="fw-bold">{PRESET_INFO[id]!.title}</div>
							<div className="small">{PRESET_INFO[id]!.text}</div>
						</button>
					</div>
				))}
			</div>

			<h2>Provider and model</h2>
			<Row
				label="AI provider"
				help={
					provider?.paid
						? "This provider charges per request. It only works if paid AI is authorized below."
						: "Runs on your computer or home network. Free."
				}
			>
				<select
					className="form-select"
					value={settings.provider}
					onChange={(event) => {
						update({ provider: event.target.value, model: "" });
						setModels([]);
						setApiKey("");
					}}
				>
					{providers.map((p) => (
						<option key={p.id} value={p.id}>
							{p.label}
						</option>
					))}
				</select>
			</Row>

			<Row
				label="Server address"
				help={
					provider && !provider.isLocal && isLocalProvider ? (
						<span className="text-danger">
							This address isn't on this computer or a home network. Only use
							servers you control, and never expose Ollama to the internet.
						</span>
					) : settings.provider === "ollama" ? (
						"Default http://localhost:11434. To use Ollama on another computer on your home network, enter its address, like http://192.168.1.20:11434 (that computer must allow network connections)."
					) : undefined
				}
			>
				<input
					className="form-control"
					value={providerConfig.baseUrl}
					onChange={(event) => updateProvider({ baseUrl: event.target.value })}
				/>
			</Row>

			{!isLocalProvider ? (
				<Row
					label="API key"
					help={
						<>
							Stored only in a private file on this computer
							(.rpg-ai-settings.json) and never shown again.
							{providerConfig.hasApiKey ? (
								<>
									{" "}
									<button
										className="btn btn-link btn-sm p-0 align-baseline"
										onClick={() => save({ apiKey: null })}
									>
										Remove saved key
									</button>
								</>
							) : null}
						</>
					}
				>
					<input
						type="password"
						className="form-control"
						autoComplete="off"
						placeholder={
							providerConfig.hasApiKey ? "A key is saved" : "No key saved"
						}
						value={apiKey}
						onChange={(event) => {
							setApiKey(event.target.value);
							setDirty(true);
						}}
					/>
				</Row>
			) : null}

			{[
				"lmstudio",
				"openai",
				"gemini",
				"groq",
				"openrouter",
				"custom",
			].includes(settings.provider) ? (
				<Row
					label="JSON mode"
					help="How to ask this server for structured replies. Use 'object' or 'none' if the server rejects schemas."
				>
					<select
						className="form-select"
						value={providerConfig.jsonMode ?? "schema"}
						onChange={(event) =>
							updateProvider({ jsonMode: event.target.value })
						}
					>
						<option value="schema">JSON schema (best)</option>
						<option value="object">JSON object</option>
						<option value="none">None (rely on instructions)</option>
					</select>
				</Row>
			) : null}

			<Row
				label="Model"
				help={
					modelsError ? (
						<span className="text-danger">
							Couldn't list models: {modelsError}
						</span>
					) : settings.provider === "ollama" &&
					  settings.model &&
					  !modelInstalled ? (
						<span className="text-danger">
							Not installed. Open a terminal and run:{" "}
							<code>ollama pull {settings.model}</code>
						</span>
					) : models.length > 0 ? (
						`${models.length} model${models.length === 1 ? "" : "s"} available.`
					) : undefined
				}
			>
				<div className="d-flex gap-2">
					<input
						className="form-control"
						list="rpg-ai-models"
						value={settings.model}
						placeholder="e.g. qwen3:8b"
						onChange={(event) => update({ model: event.target.value })}
					/>
					<datalist id="rpg-ai-models">
						{models.map((m) => (
							<option key={m.name} value={m.name}>
								{[m.parameterSize, formatSize(m.sizeBytes)]
									.filter(Boolean)
									.join(", ")}
							</option>
						))}
					</datalist>
					<button
						className="btn btn-secondary text-nowrap"
						onClick={() => loadModels(settings.provider)}
					>
						Refresh list
					</button>
				</div>
				{models.length > 0 ? (
					<div className="mt-1 small">
						{models.slice(0, 12).map((m) => (
							<button
								key={m.name}
								className={`btn btn-sm me-1 mb-1 ${m.name === settings.model ? "btn-primary" : "btn-outline-secondary"}`}
								onClick={() => update({ model: m.name })}
							>
								{m.name}
								{m.sizeBytes ? ` (${formatSize(m.sizeBytes)})` : ""}
							</button>
						))}
					</div>
				) : null}
			</Row>

			<Row
				label="Paid AI"
				help="Off by default. While off, the game never sends requests to a paid service, and there is no automatic fallback to one."
			>
				<div className="form-check mt-2">
					<input
						className="form-check-input"
						type="checkbox"
						id="rpg-paid"
						checked={settings.paidProvidersAuthorized}
						onChange={(event) =>
							update({ paidProvidersAuthorized: event.target.checked }, true)
						}
					/>
					<label className="form-check-label" htmlFor="rpg-paid">
						I authorize requests to paid AI services I've configured, and
						understand they may cost money
					</label>
				</div>
			</Row>

			<h2>Performance</h2>
			<Row
				label="Context size (tokens)"
				help="How much the model can read at once. Bigger uses more video memory. 4096 is right for qwen3:8b on 8 GB."
			>
				<input
					type="number"
					className="form-control"
					min={1024}
					step={512}
					value={settings.contextWindow}
					onChange={(event) =>
						update({ contextWindow: Number(event.target.value) })
					}
				/>
			</Row>
			<Row
				label="Max response (tokens)"
				help="Longest reply allowed. About 0.75 words per token."
			>
				<input
					type="number"
					className="form-control"
					min={100}
					step={50}
					value={settings.maxResponseTokens}
					onChange={(event) =>
						update({ maxResponseTokens: Number(event.target.value) })
					}
				/>
			</Row>
			<Row label="Temperature" help="Higher is more varied, lower is steadier.">
				<input
					type="number"
					className="form-control"
					min={0}
					max={2}
					step={0.1}
					value={settings.temperature}
					onChange={(event) =>
						update({ temperature: Number(event.target.value) })
					}
				/>
			</Row>
			<Row
				label="Reasoning"
				help="Lets the model think before answering. Better decisions, but much slower on a laptop."
			>
				<select
					className="form-select"
					value={settings.reasoning}
					onChange={(event) =>
						update({ reasoning: event.target.value as Settings["reasoning"] })
					}
				>
					<option value="off">Off</option>
					<option value="complexOnly">Only for complex decisions</option>
					<option value="always">Always</option>
				</select>
			</Row>
			<Row
				label="Streaming"
				help="Show replies word by word as they're written."
			>
				<div className="form-check mt-2">
					<input
						className="form-check-input"
						type="checkbox"
						checked={settings.streaming}
						onChange={(event) =>
							update({ streaming: event.target.checked }, true)
						}
					/>
				</div>
			</Row>
			<Row label="Timeout (seconds)">
				<input
					type="number"
					className="form-control"
					min={5}
					value={Math.round(settings.timeoutMs / 1000)}
					onChange={(event) =>
						update({ timeoutMs: Number(event.target.value) * 1000 }, true)
					}
				/>
			</Row>
			<Row
				label="Requests at once"
				help="Keep at 1 on a laptop. Extra requests wait in a queue."
			>
				<input
					type="number"
					className="form-control"
					min={1}
					max={8}
					value={settings.maxConcurrent}
					onChange={(event) =>
						update({ maxConcurrent: Number(event.target.value) })
					}
				/>
			</Row>
			<Row
				label="Retries for invalid replies"
				help="How many times to ask the model to fix a reply the game can't use."
			>
				<input
					type="number"
					className="form-control"
					min={0}
					max={5}
					value={settings.maxRetries}
					onChange={(event) =>
						update({ maxRetries: Number(event.target.value) }, true)
					}
				/>
			</Row>
			{settings.provider === "ollama" ? (
				<Row
					label="Keep model loaded"
					help="How long Ollama keeps the model in memory after a request, like 10m or 1h. 0 frees memory right away."
				>
					<input
						className="form-control"
						value={settings.keepAlive}
						onChange={(event) =>
							update({ keepAlive: event.target.value }, true)
						}
					/>
				</Row>
			) : null}

			<h2>Gameplay</h2>
			<Row
				label="Narrative frequency"
				help="How often characters reach out on their own (used by later phases)."
			>
				<select
					className="form-select"
					value={settings.narrativeFrequency}
					onChange={(event) =>
						update(
							{
								narrativeFrequency: event.target
									.value as Settings["narrativeFrequency"],
							},
							true,
						)
					}
				>
					<option value="low">Low</option>
					<option value="normal">Normal</option>
					<option value="high">High</option>
				</select>
			</Row>

			<h2>Task assignment</h2>
			<p className="text-body-secondary">
				Optional: use a different provider or model for some jobs. Leave blank
				to use the main model.
			</p>
			{Object.keys(TASK_LABELS).map((task) => {
				const assignment = settings.tasks[task] ?? {};
				return (
					<Row key={task} label={TASK_LABELS[task]!}>
						<div className="d-flex gap-2">
							<select
								className="form-select"
								value={assignment.provider ?? ""}
								onChange={(event) =>
									update(
										{
											tasks: {
												...settings.tasks,
												[task]: {
													...assignment,
													provider: event.target.value || undefined,
												},
											},
										},
										true,
									)
								}
							>
								<option value="">Main provider</option>
								{providers.map((p) => (
									<option key={p.id} value={p.id}>
										{p.label}
									</option>
								))}
							</select>
							<input
								className="form-control"
								placeholder="Main model"
								value={assignment.model ?? ""}
								onChange={(event) =>
									update(
										{
											tasks: {
												...settings.tasks,
												[task]: {
													...assignment,
													model: event.target.value || undefined,
												},
											},
										},
										true,
									)
								}
							/>
						</div>
					</Row>
				);
			})}

			<h2>Troubleshooting</h2>
			<Row
				label="Debug logging"
				help="Prints AI requests and timings in the terminal running the game."
			>
				<div className="form-check mt-2">
					<input
						className="form-check-input"
						type="checkbox"
						checked={settings.debugLogging}
						onChange={(event) =>
							update({ debugLogging: event.target.checked }, true)
						}
					/>
				</div>
			</Row>

			<div
				className="position-sticky bottom-0 bg-body py-2 border-top d-flex gap-2 align-items-center"
				style={{ zIndex: 10 }}
			>
				<button
					className="btn btn-primary"
					onClick={() => save()}
					disabled={saving || !dirty}
				>
					{saving ? "Saving..." : "Save settings"}
				</button>
				<button
					className="btn btn-secondary"
					onClick={() => load()}
					disabled={saving || !dirty}
				>
					Discard changes
				</button>
				{notice ? <span className="text-success">{notice}</span> : null}
				{error ? <span className="text-danger">{error}</span> : null}
			</div>
		</div>
	);
};

export default AiSettings;
