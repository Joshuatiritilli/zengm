// Franchise RPG: the Executive Office, the player's home base. Left side is a briefing dashboard built from ZenGM's
// state; right side is the conversation with the Assistant GM.
import clsx from "clsx";
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from "react";
import useTitleBar from "../../hooks/useTitleBar.tsx";
import { helpers } from "../../util/helpers.ts";
import { toWorker } from "../../util/toWorker.ts";
import type { View } from "../../../common/types.ts";
import type {
	RpgAiStatus,
	RpgPromiseDisplay,
	RpgChatDisplayMessage,
	RpgConversation,
	RpgStreamState,
	RpgTradeAsset,
	RpgTradeAttachment,
	RpgTradeOffer,
} from "../../../common/rpgTypes.ts";

type OfficeInfo = Awaited<ReturnType<typeof getOfficeInfo>>;
const getOfficeInfo = (characterId?: string) =>
	toWorker("rpg", "getOffice", characterId);

const getTradeScreenDeal = () =>
	toWorker("rpg", "getTradeScreenDeal", undefined);

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
	<div className="card mb-3">
		<div className="card-header fw-bold py-2">{title}</div>
		<div className="card-body py-2">{children}</div>
	</div>
);

const List = ({ items, empty }: { items: string[]; empty: string }) =>
	items.length === 0 ? (
		<p className="text-body-secondary mb-0">{empty}</p>
	) : (
		<ul className="list-unstyled mb-0">
			{items.map((item, i) => (
				<li key={i} className="mb-1">
					{item}
				</li>
			))}
		</ul>
	);

const moodText = (x: number) =>
	x > 0.5
		? "pleased"
		: x > -0.25
			? "neutral"
			: x > -0.75
				? "uneasy"
				: "unhappy";

const Briefing = (props: View<"executiveOffice">) => {
	const { overview, finances } = props;
	return (
		<>
			<Card title="Today">
				{overview ? (
					<>
						<div className="fs-5">{overview.date}</div>
						<div>{overview.userTeam}</div>
						{overview.standing ? <div>{overview.standing}</div> : null}
						<div className="text-body-secondary">
							Trade deadline: {overview.tradeDeadline}
						</div>
					</>
				) : (
					<p className="mb-0">League info unavailable.</p>
				)}
				{props.unreadMessages > 0 ? (
					<div className="mt-2">
						<a href={helpers.leagueUrl(["inbox"])} className="text-danger">
							{props.unreadMessages} unread message
							{props.unreadMessages === 1 ? "" : "s"} from ownership
						</a>
					</div>
				) : null}
			</Card>
			<Card title="Schedule">
				<div className="fw-bold small text-uppercase">Next up</div>
				<List items={props.upcoming} empty="No upcoming games." />
				<div className="fw-bold small text-uppercase mt-2">Recent results</div>
				<List items={props.recentResults} empty="No games played yet." />
			</Card>
			<Card title="Payroll and finances">
				{overview ? (
					<table className="table table-sm table-borderless mb-0">
						<tbody>
							<tr>
								<td>Payroll</td>
								<td className="text-end">{overview.payroll}</td>
							</tr>
							<tr>
								<td>Salary cap</td>
								<td className="text-end">{overview.salaryCap}</td>
							</tr>
							<tr>
								<td>Cap space</td>
								<td className="text-end">{overview.capSpace}</td>
							</tr>
							<tr>
								<td>Luxury tax line</td>
								<td className="text-end">{overview.luxuryTaxLine}</td>
							</tr>
							{finances ? (
								<>
									<tr>
										<td>Revenue (season)</td>
										<td className="text-end">{finances.totalRevenue}</td>
									</tr>
									<tr>
										<td>Profit (season)</td>
										<td className="text-end">{finances.profit}</td>
									</tr>
									<tr>
										<td>Cash</td>
										<td className="text-end">{finances.cash}</td>
									</tr>
								</>
							) : null}
						</tbody>
					</table>
				) : null}
				{finances?.ownerMood ? (
					<div className="mt-2 small">
						Ownership is {moodText(finances.ownerMood.wins)} with winning,{" "}
						{moodText(finances.ownerMood.playoffs)} with the playoffs and{" "}
						{moodText(finances.ownerMood.money)} with finances.
					</div>
				) : null}
			</Card>
			<Card title="League news">
				<List items={props.news} empty="No news yet this season." />
			</Card>
		</>
	);
};

const AiNotice = ({
	status,
	onRecheck,
	checking,
}: {
	status: RpgAiStatus | undefined;
	onRecheck: () => void;
	checking: boolean;
}) => {
	if (!status || status.ready) {
		return null;
	}
	return (
		<div className="alert alert-warning">
			<p className="fw-bold mb-1">
				{status.reachable
					? "AI conversations are paused"
					: "The game's AI service isn't running"}
			</p>
			<p className="mb-2">{status.message}</p>
			{status.code === "unreachable" && status.provider === "ollama" ? (
				<p className="mb-2 small">
					Ollama is free and runs on your computer. Install it from ollama.com,
					open it, then run <code>ollama pull qwen3:8b</code> once in a
					terminal.
				</p>
			) : null}
			<p className="mb-0 small">
				Everything else in the game keeps working. Your conversations are saved
				and pick up where they left off.
			</p>
			<div className="mt-2 d-flex gap-2">
				<button
					className="btn btn-sm btn-warning"
					onClick={onRecheck}
					disabled={checking}
				>
					{checking ? "Checking..." : "Check again"}
				</button>
				<a className="btn btn-sm btn-secondary" href="/settings/ai">
					AI Settings
				</a>
			</div>
		</div>
	);
};

const formatMs = (ms: number) =>
	ms >= 10_000 ? `${Math.round(ms / 1000)}s` : `${(ms / 1000).toFixed(1)}s`;

const VERDICT_BADGE: Record<string, [string, string]> = {
	accept: ["text-bg-success", "They accept"],
	close: ["text-bg-warning", "Close, but no"],
	bad: ["text-bg-danger", "They say no"],
	insulting: ["text-bg-danger", "Way off"],
};

const TradeResult = ({
	trade,
	onApprove,
	busy,
}: {
	trade: RpgTradeAttachment;
	onApprove?: (useCounter: boolean) => void;
	busy: boolean;
}) => {
	const e = trade.evaluation;
	const [badgeClass, badgeText] = !e.ok
		? ["text-bg-danger", "Not possible"]
		: e.warning
			? ["text-bg-danger", "Breaks salary rules"]
			: VERDICT_BADGE[e.verdict!]!;
	const canMake = e.ok && !e.warning && e.verdict === "accept";
	return (
		<div className="mt-2 pt-2 border-top small" data-testid="trade-result">
			<div className="fw-bold mb-1">
				Trade offer{" "}
				<span className={clsx("badge", badgeClass)}>{badgeText}</span>
				{trade.executed ? (
					<span className="badge text-bg-success ms-1">Done</span>
				) : null}
			</div>
			<div>You send: {e.giveLabels.join("; ") || "nothing"}</div>
			<div>You get: {e.getLabels.join("; ") || "nothing"}</div>
			{e.errors.length > 0 ? (
				<div className="text-danger">{e.errors.join(" ")}</div>
			) : null}
			{e.warning ? <div className="text-danger">{e.warning}</div> : null}
			{e.rosterNote ? <div className="text-warning">{e.rosterNote}</div> : null}
			{trade.counter ? (
				<div className="mt-1">
					<span className="fw-bold">Their counter:</span> you send{" "}
					{trade.counter.evaluation.giveLabels.join("; ")}, you get{" "}
					{trade.counter.evaluation.getLabels.join("; ") || "nothing"}
					{trade.counter.evaluation.rosterNote ? (
						<div className="text-warning">
							{trade.counter.evaluation.rosterNote}
						</div>
					) : null}
				</div>
			) : null}
			{onApprove && !trade.executed ? (
				<div className="d-flex gap-2 mt-2">
					{canMake ? (
						<button
							className="btn btn-sm btn-success"
							disabled={busy}
							onClick={() => onApprove(false)}
						>
							Make this trade
						</button>
					) : null}
					{trade.counter ? (
						<button
							className="btn btn-sm btn-outline-success"
							disabled={busy}
							onClick={() => onApprove(true)}
						>
							Accept their counter
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
};

type TradeBoard = {
	tid: number;
	mine: RpgTradeAsset[];
	theirs: RpgTradeAsset[];
};

const emptyOffer = (tid: number): RpgTradeOffer => ({
	tid,
	give: { pids: [], dpids: [] },
	get: { pids: [], dpids: [] },
});

const AssetList = ({
	assets,
	side,
	offer,
	onToggle,
	disabled,
}: {
	assets: RpgTradeAsset[];
	side: "give" | "get";
	offer: RpgTradeOffer;
	onToggle: (side: "give" | "get", asset: RpgTradeAsset) => void;
	disabled: boolean;
}) => (
	<div
		className="border rounded p-1"
		style={{ maxHeight: 180, overflowY: "auto" }}
	>
		{assets.map((a) => {
			const list = a.kind === "player" ? offer[side].pids : offer[side].dpids;
			const id = `trade-${side}-${a.kind}-${a.id}`;
			return (
				<div className="form-check small" key={id} title={a.untradable}>
					<input
						className="form-check-input"
						type="checkbox"
						id={id}
						checked={list.includes(a.id)}
						disabled={disabled || !!a.untradable}
						onChange={() => onToggle(side, a)}
					/>
					<label
						className={clsx(
							"form-check-label",
							a.untradable ? "text-body-secondary" : "",
						)}
						htmlFor={id}
					>
						{a.label}
						{a.untradable ? " (untradable)" : ""}
					</label>
				</div>
			);
		})}
	</div>
);

const TradeBuilder = ({
	board,
	offer,
	setOffer,
	onPropose,
	onLoadTradeScreen,
	disabled,
	gmName,
}: {
	board: TradeBoard;
	offer: RpgTradeOffer;
	setOffer: (offer: RpgTradeOffer) => void;
	onPropose: (note: string) => void;
	onLoadTradeScreen: () => void;
	disabled: boolean;
	gmName: string;
}) => {
	const [note, setNote] = useState("");
	const toggle = (side: "give" | "get", a: RpgTradeAsset) => {
		const key = a.kind === "player" ? "pids" : "dpids";
		const list = offer[side][key];
		setOffer({
			...offer,
			[side]: {
				...offer[side],
				[key]: list.includes(a.id)
					? list.filter((x) => x !== a.id)
					: [...list, a.id],
			},
		});
	};
	const count =
		offer.give.pids.length +
		offer.give.dpids.length +
		offer.get.pids.length +
		offer.get.dpids.length;
	return (
		<div className="card mb-3" data-testid="trade-builder">
			<div className="card-header fw-bold py-2">
				Trade card: make {gmName} an offer
			</div>
			<div className="card-body py-2">
				<div className="row g-2">
					<div className="col-md-6">
						<div className="small fw-bold mb-1">You send</div>
						<AssetList
							assets={board.mine}
							side="give"
							offer={offer}
							onToggle={toggle}
							disabled={disabled}
						/>
					</div>
					<div className="col-md-6">
						<div className="small fw-bold mb-1">You get</div>
						<AssetList
							assets={board.theirs}
							side="get"
							offer={offer}
							onToggle={toggle}
							disabled={disabled}
						/>
					</div>
				</div>
				<div className="d-flex gap-2 mt-2">
					<input
						className="form-control form-control-sm"
						placeholder="Anything to say with the offer (optional)"
						value={note}
						onChange={(event) => setNote(event.target.value)}
						disabled={disabled}
					/>
					<button
						className="btn btn-sm btn-primary text-nowrap"
						disabled={disabled || count === 0}
						onClick={() => {
							onPropose(note);
							setNote("");
						}}
					>
						Propose trade
					</button>
					<button
						className="btn btn-sm btn-outline-secondary text-nowrap"
						disabled={disabled}
						onClick={onLoadTradeScreen}
						title="Use the deal you built on the Trade screen"
					>
						Load from Trade screen
					</button>
					<button
						className="btn btn-sm btn-outline-secondary"
						disabled={disabled || count === 0}
						onClick={() => setOffer(emptyOffer(board.tid))}
					>
						Clear
					</button>
				</div>
				<div className="small text-body-secondary mt-1">
					The game decides whether they accept, using its own trade logic. Your
					relationship with {gmName} can tip a close deal. Nothing happens until
					you click "Make this trade".
				</div>
			</div>
		</div>
	);
};

const Message = ({
	message,
	onRegenerate,
	onApproveTrade,
	busy = false,
}: {
	message: RpgChatDisplayMessage;
	onRegenerate?: () => void;
	onApproveTrade?: (messageId: number, useCounter: boolean) => void;
	busy?: boolean;
}) => {
	const isUser = message.role === "user";
	const s = message.structured;
	return (
		<div className={clsx("d-flex mb-3", isUser ? "justify-content-end" : "")}>
			<div
				className={clsx(
					"rounded px-3 py-2",
					isUser ? "bg-primary text-white" : "bg-body-tertiary border",
				)}
				style={{ maxWidth: "85%", whiteSpace: "pre-wrap" }}
			>
				{message.text}
				{s && (s.proposedActions.length > 0 || s.commitments.length > 0) ? (
					<div className="mt-2 pt-2 border-top small">
						{s.proposedActions.map((a, i) => (
							<div key={`a${i}`}>
								<span className="badge text-bg-secondary me-1">{a.type}</span>
								{a.description}
							</div>
						))}
						{s.commitments.map((c, i) => (
							<div key={`c${i}`}>
								<span className="badge text-bg-warning me-1">
									{c.madeBy === "player" ? "Your promise" : "Their promise"}
								</span>
								{c.description}
								{c.dueBy && c.dueBy !== "unspecified" ? ` (by ${c.dueBy})` : ""}
							</div>
						))}
					</div>
				) : null}
				{message.trade ? (
					<TradeResult
						trade={message.trade}
						busy={busy}
						onApprove={
							onApproveTrade
								? (useCounter) => onApproveTrade(message.id, useCounter)
								: undefined
						}
					/>
				) : null}
				{!isUser ? (
					<div className="small text-body-secondary mt-1 d-flex gap-2 flex-wrap">
						{message.toolCalls && message.toolCalls.length > 0 ? (
							<span
								title={message.toolCalls
									.map((t) => `${t.name}: ${(t.input as any)?.subject ?? ""}`)
									.join(", ")}
							>
								Checked {message.toolCalls.length} report
								{message.toolCalls.length === 1 ? "" : "s"}
							</span>
						) : null}
						{message.meta?.model ? (
							<span title={message.meta.provider}>
								{message.meta.model}
								{message.meta.ms ? `, ${formatMs(message.meta.ms)}` : ""}
							</span>
						) : null}
						{onRegenerate ? (
							<button
								className="btn btn-link btn-sm p-0 align-baseline"
								onClick={onRegenerate}
							>
								Regenerate
							</button>
						) : null}
					</div>
				) : null}
			</div>
		</div>
	);
};

const PHASE_TEXT: Record<RpgStreamState["phase"], string> = {
	waiting: "is thinking...",
	queued: "is waiting for the AI (another request is running)...",
	preparing: "is thinking...",
	lookingUp: "is checking the reports...",
	writing: "is talking...",
	retrying: "is collecting their thoughts...",
	summarizing: "is thinking...",
	done: "",
	error: "",
	cancelled: "",
};

let requestCounter = 0;
const newRequestId = () => `ui-${Date.now()}-${requestCounter++}`;

const Chat = () => {
	const [status, setStatus] = useState<RpgAiStatus | undefined>();
	const [checking, setChecking] = useState(false);
	const [office, setOffice] = useState<OfficeInfo | undefined>();
	const [characterId, setCharacterId] = useState<string>("assistant-gm");
	const [channel, setChannel] = useState<RpgConversation["channel"]>("office");
	const [conversationId, setConversationId] = useState<number | undefined>();
	const [messages, setMessages] = useState<RpgChatDisplayMessage[]>([]);
	const [draft, setDraft] = useState("");
	const [requestId, setRequestId] = useState<string | undefined>();
	const [stream, setStream] = useState<RpgStreamState | undefined>();
	const [error, setError] = useState<string | undefined>();
	const [board, setBoard] = useState<TradeBoard | undefined>();
	const [offer, setOffer] = useState<RpgTradeOffer | undefined>();
	const [tradeNotice, setTradeNotice] = useState<string | undefined>();
	const [approving, setApproving] = useState(false);
	const [screenDeal, setScreenDeal] = useState<
		Awaited<ReturnType<typeof getTradeScreenDeal>> | undefined
	>();
	const bottomRef = useRef<HTMLDivElement>(null);
	const sending = requestId !== undefined;

	const refreshOffice = useCallback(async (id?: string) => {
		const info = await getOfficeInfo(id);
		setOffice(info);
		return info;
	}, []);

	// Switch who you're talking to, and open your latest conversation with them
	const selectCharacter = useCallback(
		async (id: string) => {
			setError(undefined);
			setCharacterId(id);
			setChannel("office");
			setTradeNotice(undefined);
			const info = await refreshOffice(id);
			if (info.character.role === "rivalGm") {
				const b = await toWorker("rpg", "getTradeBoard", id);
				setBoard(b);
				// Start from the deal on the Trade screen when it's with this team
				const deal = await getTradeScreenDeal();
				setScreenDeal(deal);
				if (deal && deal.offer.tid === b.tid) {
					setOffer(deal.offer);
					setTradeNotice(
						`Loaded your Trade screen deal with the ${deal.teamName}.`,
					);
				} else {
					setOffer(emptyOffer(b.tid));
				}
			} else {
				setBoard(undefined);
				setOffer(undefined);
			}
			const latest = info.conversations[0];
			setConversationId(latest?.id);
			setMessages(
				latest ? await toWorker("rpg", "getConversation", latest.id!) : [],
			);
		},
		[refreshOffice],
	);

	const recheck = useCallback(async () => {
		setChecking(true);
		try {
			setStatus(await toWorker("rpg", "getStatus", undefined));
		} finally {
			setChecking(false);
		}
	}, []);

	useEffect(() => {
		(async () => {
			await recheck();
			await selectCharacter("assistant-gm");
		})();
	}, [recheck, selectCharacter]);

	// While a reply is being written, poll the worker for the streamed text
	useEffect(() => {
		if (requestId === undefined) {
			setStream(undefined);
			return;
		}
		let stopped = false;
		const poll = async () => {
			while (!stopped) {
				const state = await toWorker("rpg", "getStream", requestId);
				if (!stopped) {
					setStream(state);
				}
				await new Promise((resolve) => setTimeout(resolve, 150));
			}
		};
		poll();
		return () => {
			stopped = true;
		};
	}, [requestId]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ block: "nearest" });
	}, [messages, sending, stream?.text]);

	const openConversation = async (conversation: RpgConversation) => {
		setError(undefined);
		setConversationId(conversation.id);
		setMessages(await toWorker("rpg", "getConversation", conversation.id!));
	};

	const startNew = () => {
		setError(undefined);
		setConversationId(undefined);
		setMessages([]);
	};

	const handleError = async (error_: unknown) => {
		const message = error_ instanceof Error ? error_.message : String(error_);
		if (message !== "Cancelled.") {
			setError(message);
		}
		// The AI may have gone away; refresh the status so the notice explains what to do
		await recheck();
	};

	const send = async () => {
		const text = draft.trim();
		if (text === "" || sending) {
			return;
		}
		const id = newRequestId();
		setRequestId(id);
		setError(undefined);
		const pending: RpgChatDisplayMessage = {
			id: -1,
			role: "user",
			text,
			gameDate: undefined as any,
			createdAtMs: Date.now(),
		};
		setMessages((prev) => [...prev, pending]);
		setDraft("");
		try {
			const result = await toWorker("rpg", "sendMessage", {
				conversationId,
				characterId,
				channel,
				text,
				requestId: id,
			});
			setConversationId(result.conversationId);
			setMessages(
				await toWorker("rpg", "getConversation", result.conversationId),
			);
			await refreshOffice(characterId);
			// Talking about players with another GM fills in the trade card
			if (board && offer) {
				const empty =
					offer.give.pids.length +
						offer.give.dpids.length +
						offer.get.pids.length +
						offer.get.dpids.length ===
					0;
				const suggested = await toWorker("rpg", "suggestOffer", {
					characterId,
					text,
				});
				if (suggested && empty) {
					setOffer(suggested);
				}
			}
		} catch (error_) {
			// Nothing was saved, so put the message back in the box to try again
			setMessages((prev) => prev.filter((m) => m !== pending));
			setDraft(text);
			await handleError(error_);
		} finally {
			setRequestId(undefined);
		}
	};

	// The Trade screen is often open in another window: look again when this window gets focus
	useEffect(() => {
		const refresh = async () => setScreenDeal(await getTradeScreenDeal());
		refresh();
		window.addEventListener("focus", refresh);
		return () => window.removeEventListener("focus", refresh);
	}, []);

	const loadTradeScreen = async () => {
		const deal = await getTradeScreenDeal();
		setScreenDeal(deal);
		if (!board) {
			return;
		}
		if (deal && deal.offer.tid === board.tid) {
			setOffer(deal.offer);
			setTradeNotice(
				`Loaded your Trade screen deal with the ${deal.teamName}.`,
			);
		} else {
			setTradeNotice(
				deal
					? `Your Trade screen deal is with the ${deal.teamName}, not this team.`
					: "There's no deal on the Trade screen yet.",
			);
		}
	};

	const proposeTrade = async (note: string) => {
		if (!offer || sending) {
			return;
		}
		const id = newRequestId();
		setRequestId(id);
		setError(undefined);
		setTradeNotice(undefined);
		try {
			const result = await toWorker("rpg", "offerTrade", {
				conversationId,
				characterId,
				channel,
				offer,
				note,
				requestId: id,
			});
			setConversationId(result.conversationId);
			setMessages(
				await toWorker("rpg", "getConversation", result.conversationId),
			);
			await refreshOffice(characterId);
		} catch (error_) {
			await handleError(error_);
		} finally {
			setRequestId(undefined);
		}
	};

	const approveTrade = async (messageId: number, useCounter: boolean) => {
		setApproving(true);
		setError(undefined);
		try {
			const result = await toWorker("rpg", "approve", {
				messageId,
				useCounter,
			});
			setTradeNotice(result.message);
			if (conversationId !== undefined) {
				setMessages(await toWorker("rpg", "getConversation", conversationId));
			}
			if (result.done) {
				const b = await toWorker("rpg", "getTradeBoard", characterId);
				setBoard(b);
				setOffer(emptyOffer(b.tid));
			}
			await refreshOffice(characterId);
		} catch (error_) {
			await handleError(error_);
		} finally {
			setApproving(false);
		}
	};

	const regenerate = async () => {
		if (sending || conversationId === undefined) {
			return;
		}
		const id = newRequestId();
		setRequestId(id);
		setError(undefined);
		// Hide the old reply while the new one is written
		setMessages((prev) =>
			prev.at(-1)?.role === "assistant" ? prev.slice(0, -1) : prev,
		);
		try {
			await toWorker("rpg", "regenerate", { conversationId, requestId: id });
			await refreshOffice(characterId);
		} catch (error_) {
			await handleError(error_);
		} finally {
			setMessages(await toWorker("rpg", "getConversation", conversationId));
			setRequestId(undefined);
		}
	};

	const cancel = async () => {
		if (requestId !== undefined) {
			await toWorker("rpg", "cancel", requestId);
		}
	};

	const agm = office?.character;
	const contactGroups = office
		? (["Your staff", "Ownership", "Your players", "Other GMs"] as const).map(
				(group) => ({
					group,
					contacts: office.contacts.filter((c) => c.group === group),
				}),
			)
		: [];
	const ready = !!status?.ready;
	const lastMessage = messages.at(-1);

	return (
		<>
			<div className="card mb-3">
				<div className="card-header py-2 d-flex gap-2 align-items-center flex-wrap">
					<label className="small fw-bold mb-0" htmlFor="rpg-contact">
						Talk to
					</label>
					<select
						id="rpg-contact"
						className="form-select form-select-sm"
						style={{ maxWidth: 260 }}
						value={characterId}
						disabled={sending}
						onChange={(event) => selectCharacter(event.target.value)}
					>
						{contactGroups.map(({ group, contacts }) =>
							contacts.length > 0 ? (
								<optgroup key={group} label={group}>
									{contacts.map((c) => (
										<option key={c.id} value={c.id}>
											{c.name}
											{c.group === "Your players" || c.group === "Ownership"
												? ""
												: c.exists
													? ` (${c.title})`
													: ""}
										</option>
									))}
								</optgroup>
							) : null,
						)}
					</select>
					{conversationId === undefined ? (
						<select
							className="form-select form-select-sm"
							style={{ maxWidth: 140 }}
							value={channel}
							disabled={sending}
							aria-label="How to talk"
							onChange={(event) =>
								setChannel(event.target.value as RpgConversation["channel"])
							}
						>
							<option value="office">Meet in person</option>
							<option value="phone">Phone call</option>
							<option value="text">Text message</option>
						</select>
					) : null}
				</div>
				<div className="card-header d-flex align-items-center py-2">
					<div className="flex-grow-1">
						<div className="fw-bold">
							{agm ? `${agm.firstName} ${agm.lastName}` : "Assistant GM"}
						</div>
						<div className="small text-body-secondary">
							{agm ? `${agm.title}. ${agm.background}` : ""}
						</div>
						{office ? (
							<div className="small mt-1" data-testid="relationship">
								<span className="badge text-bg-light border me-1">
									Trust: {office.relationship.trust}
								</span>
								<span className="badge text-bg-light border me-1">
									Respect: {office.relationship.respect}
								</span>
								<span className="badge text-bg-light border">
									Rapport: {office.relationship.rapport}
								</span>
							</div>
						) : null}
					</div>
					<div className="d-flex gap-2 ms-2">
						{office && office.conversations.length > 0 ? (
							<select
								className="form-select form-select-sm"
								style={{ maxWidth: 220 }}
								value={conversationId ?? ""}
								disabled={sending}
								onChange={(event) => {
									const c = office.conversations.find(
										(c2) => String(c2.id) === event.target.value,
									);
									if (c) {
										openConversation(c);
									} else {
										startNew();
									}
								}}
							>
								<option value="">New conversation</option>
								{office.conversations.map((c) => (
									<option key={c.id} value={c.id}>
										{c.title}
									</option>
								))}
							</select>
						) : null}
						<button
							className="btn btn-sm btn-secondary text-nowrap"
							onClick={startNew}
							disabled={sending}
						>
							New
						</button>
					</div>
				</div>
				<div
					className="card-body"
					style={{ height: "55vh", minHeight: 300, overflowY: "auto" }}
				>
					<AiNotice status={status} onRecheck={recheck} checking={checking} />
					{screenDeal && screenDeal.characterId !== characterId ? (
						<div
							className="alert alert-info py-2 d-flex align-items-center gap-2 flex-wrap"
							data-testid="trade-screen-deal"
						>
							<span>
								You have a deal with the {screenDeal.teamName} on the Trade
								screen.
							</span>
							<button
								className="btn btn-sm btn-primary"
								disabled={sending}
								onClick={() => selectCharacter(screenDeal.characterId)}
							>
								Talk to their GM about it
							</button>
						</div>
					) : null}
					{office?.resolutions.map((r, i) => (
						<div
							key={i}
							className={clsx(
								"alert py-2",
								r.status === "kept" ? "alert-success" : "alert-danger",
							)}
						>
							Promise to {r.characterName} {r.status}: "{r.text}" ({r.reason}).
						</div>
					))}
					{messages.length === 0 && ready ? (
						<p className="text-body-secondary">
							Start a conversation. Ask about the roster, standings, finances,
							other teams or what you should do next.
						</p>
					) : null}
					{messages.map((m) => (
						<Message
							key={m.id === -1 ? "pending" : m.id}
							message={m}
							busy={approving || sending}
							onApproveTrade={approveTrade}
							onRegenerate={
								m === lastMessage && m.role === "assistant" && !sending && ready
									? regenerate
									: undefined
							}
						/>
					))}
					{sending ? (
						<>
							{stream?.text ? (
								<Message
									message={{
										id: -2,
										role: "assistant",
										text: stream.text,
										gameDate: undefined as any,
										createdAtMs: 0,
									}}
								/>
							) : null}
							<div className="d-flex align-items-center gap-2 mb-2">
								<span className="text-body-secondary fst-italic">
									{agm ? agm.firstName : "Your assistant"}{" "}
									{PHASE_TEXT[stream?.phase ?? "waiting"] || "is thinking..."}
								</span>
								<button
									className="btn btn-sm btn-outline-secondary"
									onClick={cancel}
								>
									Cancel
								</button>
							</div>
						</>
					) : null}
					{tradeNotice ? (
						<div className="alert alert-info py-2" data-testid="trade-notice">
							{tradeNotice}
						</div>
					) : null}
					{error ? <div className="alert alert-danger">{error}</div> : null}
					<div ref={bottomRef} />
				</div>
				<div className="card-footer">
					<form
						className="d-flex gap-2"
						onSubmit={(event) => {
							event.preventDefault();
							send();
						}}
					>
						<textarea
							className="form-control"
							rows={2}
							placeholder={
								ready
									? `Message ${agm?.firstName ?? ""}...`
									: "AI is not available"
							}
							value={draft}
							disabled={!ready}
							onChange={(event) => setDraft(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && !event.shiftKey) {
									event.preventDefault();
									send();
								}
							}}
						/>
						<button
							type="submit"
							className="btn btn-primary"
							disabled={!ready || sending || draft.trim() === ""}
						>
							Send
						</button>
					</form>
					<div className="small text-body-secondary mt-1 d-flex flex-wrap gap-2">
						{status?.model ? (
							<span>
								AI: {status.model} ({status.providerLabel})
							</span>
						) : null}
						{office && office.usage.requests > 0 ? (
							<span>
								{office.usage.requests} requests,{" "}
								{Math.round(office.usage.inputTokens / 1000)}k tokens in,{" "}
								{Math.round(office.usage.outputTokens / 1000)}k out
								{office.usage.estimated ? " (estimated)" : ""}, average{" "}
								{formatMs(office.usage.avgMs)}
							</span>
						) : null}
						<a href="/settings/ai">AI Settings</a>
					</div>
				</div>
			</div>
			{board && offer && agm ? (
				<TradeBuilder
					board={board}
					offer={offer}
					setOffer={setOffer}
					onPropose={proposeTrade}
					onLoadTradeScreen={loadTradeScreen}
					disabled={!ready || sending || approving}
					gmName={agm.firstName}
				/>
			) : null}
			{office ? <Promises promises={office.promises} /> : null}
		</>
	);
};

const PROMISE_BADGE: Record<RpgPromiseDisplay["status"], string> = {
	open: "text-bg-secondary",
	kept: "text-bg-success",
	broken: "text-bg-danger",
	none: "text-bg-secondary",
};

// Every promise, so the player can see what they owe and what happened
export const Promises = ({ promises }: { promises: RpgPromiseDisplay[] }) => (
	<Card title="Promises">
		{promises.length === 0 ? (
			<p className="text-body-secondary mb-0">
				No promises yet. Promises you make in conversations are tracked here,
				and the game checks the ones it can (budgets, minutes, extensions).
			</p>
		) : (
			<ul className="list-unstyled mb-0 small">
				{promises.slice(0, 12).map((p) => (
					<li key={p.id} className="mb-2">
						<span className={clsx("badge me-1", PROMISE_BADGE[p.status])}>
							{p.status === "open" && p.overdue ? "overdue" : p.status}
						</span>
						{p.madeBy === "player" ? "You to " : "From "}
						{p.characterName}: {p.text}
						<span className="text-body-secondary">
							{p.status === "open"
								? ` (due ${p.dueText}${p.checkable ? ", the game will check" : ""})`
								: p.resolution
									? ` (${p.resolution})`
									: ""}
						</span>
					</li>
				))}
			</ul>
		)}
	</Card>
);

const ExecutiveOffice = (props: View<"executiveOffice">) => {
	useTitleBar({ title: "Executive Office" });

	return (
		<div className="row">
			<div className="col-lg-4 order-2 order-lg-1">
				<Briefing {...props} />
			</div>
			<div className="col-lg-8 order-1 order-lg-2 mb-3">
				<Chat />
			</div>
		</div>
	);
};

export default ExecutiveOffice;
