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
	RpgBridgeStatus,
	RpgChatDisplayMessage,
	RpgConversation,
} from "../../../common/rpgTypes.ts";

type OfficeInfo = Awaited<ReturnType<typeof getOfficeInfo>>;
const getOfficeInfo = () => toWorker("rpg", "getOffice", undefined);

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

const BridgeNotice = ({ status }: { status: RpgBridgeStatus | undefined }) => {
	if (!status) {
		return null;
	}
	if (!status.reachable) {
		return (
			<div className="alert alert-warning">
				<p className="mb-0">{status.error}</p>
			</div>
		);
	}
	if (!status.configured) {
		return (
			<div className="alert alert-warning">
				<p className="fw-bold">AI conversations are not set up yet.</p>
				<p className="mb-0">
					In the project folder, copy <code>.env.rpg.example</code> to{" "}
					<code>.env.rpg</code>, paste your Anthropic API key after{" "}
					<code>ANTHROPIC_API_KEY=</code>, then refresh this page. The key stays
					on your computer: only the local game server reads it.
				</p>
			</div>
		);
	}
	return null;
};

const Message = ({ message }: { message: RpgChatDisplayMessage }) => {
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
				{!isUser && message.toolCalls && message.toolCalls.length > 0 ? (
					<div
						className="small text-body-secondary mt-1"
						title={message.toolCalls.map((t) => t.name).join(", ")}
					>
						Checked {message.toolCalls.length} report
						{message.toolCalls.length === 1 ? "" : "s"}
					</div>
				) : null}
			</div>
		</div>
	);
};

const Chat = () => {
	const [status, setStatus] = useState<RpgBridgeStatus | undefined>();
	const [office, setOffice] = useState<OfficeInfo | undefined>();
	const [conversationId, setConversationId] = useState<number | undefined>();
	const [messages, setMessages] = useState<RpgChatDisplayMessage[]>([]);
	const [draft, setDraft] = useState("");
	const [sending, setSending] = useState(false);
	const [error, setError] = useState<string | undefined>();
	const bottomRef = useRef<HTMLDivElement>(null);

	const refreshOffice = useCallback(async () => {
		const info = await getOfficeInfo();
		setOffice(info);
		return info;
	}, []);

	useEffect(() => {
		(async () => {
			setStatus(await toWorker("rpg", "getStatus", undefined));
			const info = await refreshOffice();
			const latest = info.conversations[0];
			if (latest) {
				setConversationId(latest.id);
				setMessages(await toWorker("rpg", "getConversation", latest.id!));
			}
		})();
	}, [refreshOffice]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ block: "nearest" });
	}, [messages, sending]);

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

	const send = async () => {
		const text = draft.trim();
		if (text === "" || sending) {
			return;
		}
		setSending(true);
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
				text,
			});
			setConversationId(result.conversationId);
			setMessages(
				await toWorker("rpg", "getConversation", result.conversationId),
			);
			await refreshOffice();
		} catch (error_) {
			setMessages((prev) => prev.filter((m) => m !== pending));
			setDraft(text);
			setError(error_ instanceof Error ? error_.message : String(error_));
		} finally {
			setSending(false);
		}
	};

	const agm = office?.character;
	const ready = status?.reachable && status.configured;

	return (
		<div className="card">
			<div className="card-header d-flex align-items-center py-2">
				<div className="flex-grow-1">
					<div className="fw-bold">
						{agm ? `${agm.firstName} ${agm.lastName}` : "Assistant GM"}
					</div>
					<div className="small text-body-secondary">
						{agm ? `${agm.title}. ${agm.background}` : ""}
					</div>
				</div>
				<div className="d-flex gap-2 ms-2">
					{office && office.conversations.length > 0 ? (
						<select
							className="form-select form-select-sm"
							style={{ maxWidth: 220 }}
							value={conversationId ?? ""}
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
				<BridgeNotice status={status} />
				{messages.length === 0 && ready ? (
					<p className="text-body-secondary">
						Start a conversation. Ask about the roster, standings, finances,
						other teams or what you should do next.
					</p>
				) : null}
				{messages.map((m) => (
					<Message key={m.id === -1 ? "pending" : m.id} message={m} />
				))}
				{sending ? (
					<p className="text-body-secondary fst-italic">
						{agm ? agm.firstName : "Your assistant"} is thinking...
					</p>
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
							ready ? "Talk to your assistant GM..." : "AI is not set up yet"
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
				{office && office.usage.requests > 0 ? (
					<div className="small text-body-secondary mt-1">
						AI usage in this league: {office.usage.requests} requests,{" "}
						{Math.round(
							(office.usage.inputTokens +
								office.usage.cacheReadInputTokens +
								office.usage.cacheCreationInputTokens) /
								1000,
						)}
						k tokens in, {Math.round(office.usage.outputTokens / 1000)}k out
					</div>
				) : null}
			</div>
		</div>
	);
};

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
