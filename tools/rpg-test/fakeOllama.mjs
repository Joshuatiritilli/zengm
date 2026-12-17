// Franchise RPG test harness (dev only, not part of the game). See docs/rpg/TESTING_STRATEGY.md.
// Fake Ollama server for end-to-end tests (no real model available in this container)
import http from "node:http";
import fs from "node:fs";
const LOG = "./ollama-requests.jsonl";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let down = false;
const server = http.createServer(async (req, res) => {
	if (req.url === "/__down") {
		down = true;
		res.end("ok");
		return;
	}
	if (req.url === "/__up") {
		down = false;
		res.end("ok");
		return;
	}
	if (down) {
		req.socket.destroy();
		return;
	}
	const json = (o) => {
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify(o));
	};
	if (req.url === "/api/version") return json({ version: "0.13.0-fake" });
	if (req.url === "/api/ps") return json({ models: [{ name: "qwen3:8b" }] });
	if (req.url === "/api/tags")
		return json({
			models: [
				{
					name: "qwen3:8b",
					size: 5_200_000_000,
					details: { parameter_size: "8.2B" },
				},
				{
					name: "qwen3:4b",
					size: 2_600_000_000,
					details: { parameter_size: "4.0B" },
				},
			],
		});
	if (req.url !== "/api/chat") {
		res.statusCode = 404;
		return json({ error: "not found" });
	}
	let body = "";
	for await (const c of req) body += c;
	const r = JSON.parse(body);
	const all = r.messages.map((m) => m.content).join("\n");
	const last = r.messages.at(-1).content;
	const firstUser =
		r.messages.filter((m) => m.role === "user").at(-1)?.content ?? "";
	fs.appendFileSync(
		LOG,
		JSON.stringify({
			model: r.model,
			num_ctx: r.options?.num_ctx,
			num_predict: r.options?.num_predict,
			think: r.think,
			hasFormat: !!r.format,
			messages: r.messages.length,
			chars: all.length,
			lastUser: last.slice(-300),
			system: r.messages[0].content.slice(0, 400),
			hasFinances: all.includes("Finances:"),
			hasOwnerMood: all.includes("Owner mood"),
			textChannel: all.includes("text message exchange"),
			keptMemory: all.includes("kept a promise"),
			hasFreeAgents: all.includes("Free agents (unsigned"),
			hasDraftDeal: all.includes("TRADE SCREEN DRAFT"),
			hasTradeStatus: all.includes("requires a trade"),
			hasSituation: all.includes("realistically do"),
			hasAffordability:
				all.includes("affordable for you") ||
				all.includes("AFFORDABLE for you"),
		}) + "\n",
	);
	if (r.model !== "qwen3:8b" && r.model !== "qwen3:4b") {
		res.statusCode = 404;
		return json({
			error: `model "${r.model}" not found, try pulling it first`,
		});
	}

	let out;
	const gmLine =
		r.messages
			.filter((m) => m.role === "user")
			.map((m) => m.content)
			.find((c) => c.includes("GM:")) ?? "";
	const gm = gmLine.slice(gmLine.lastIndexOf("GM:"));
	if (last.includes("Reply with only this JSON")) {
		out = JSON.stringify({ ok: true });
	} else if (!r.format) {
		out =
			"Notes: The GM and the assistant discussed the roster, cap space and promised scouting budget.";
	} else if (last.includes("That response was invalid")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "Sorry, let me say that properly. FIXED_AFTER_RETRY.",
			tone: "apologetic",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (last.includes("not in this league")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "My mistake. Sticking to our league. NAMES_FIXED.",
			tone: "calm",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (gm.includes("REALNAMES")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "We should chase LeBron James like the Lakers did.",
			tone: "eager",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (gm.includes("BADJSON")) {
		out = "Sure boss, here's what I think: we should trade.";
	} else if (last.includes("Follow THE GAME'S DECISION")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "Let me correct myself: not enough for us. VERDICT_FIXED.",
			tone: "firm",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (last.includes("THE GAME'S DECISION")) {
		const accept = last.includes("Your team's decision: ACCEPT");
		const sayYes = last.includes("SAYYES");
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: sayYes
				? "You've got a deal, let's do it."
				: accept
					? "I can do that. DECISION_ACCEPT."
					: `Not enough for us. DECISION_REJECT${last.includes("Your counteroffer") ? " WITH_COUNTER" : ""}.`,
			tone: "businesslike",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (last.includes("You said you'd check")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: `DEFER_RESOLVED ${last.includes("Free agents (unsigned") ? "WITH_FA_DATA" : "NO_FA_DATA"}. Sign the best affordable guard.`,
			tone: "decisive",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (gm.includes("DEFER")) {
		// Imitates qwen3:8b promising to check instead of answering
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue:
				"I need to check their stats. Let me look up their recent performance and compare them to our needs.",
			tone: "thoughtful",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (last.includes("LOOKUP RESULTS")) {
		const results = last.split("\n").slice(1, 3).join(" | ");
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: `I checked the reports. LOOKUP_ANSWERED: ${results.slice(0, 120)}`,
			tone: "informative",
			proposedActions: [
				{ type: "scouting", description: "Scout the trade market" },
			],
			commitments: [],
			memoryNotes: [],
		});
	} else if (gm.includes("LOOKUP")) {
		out = JSON.stringify({
			mode: "lookup",
			lookups: [
				{ type: "standings", subject: "league" },
				{ type: "player", subject: "Zzyzx Notaplayer" },
			],
			dialogue: "",
			tone: "",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	} else if (gm.includes("extend his contract?")) {
		// Imitates qwen3:8b over-reporting a promise for a plain question
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "Our best guy is clearly worth a look. QUESTION_ANSWERED.",
			tone: "thoughtful",
			proposedActions: [],
			commitments: [
				{
					madeBy: "player",
					description: "Extend the best player's contract",
					dueBy: "unspecified",
				},
			],
			memoryNotes: [],
		});
	} else if (gm.includes("PROMISE")) {
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: "I'll hold you to that budget. PROMISE_NOTED.",
			tone: "pleased",
			proposedActions: [],
			commitments: [
				{
					madeBy: "player",
					description: "Increase the scouting budget before the draft",
					dueBy: "before the draft",
				},
			],
			memoryNotes: ["GM prefers young, athletic players"],
		});
	} else {
		const facts = (
			firstUser.match(/GAME FACTS:\n([\s\S]*?)(\n\n|$)/)?.[1] ?? ""
		).split("\n").length;
		const remembers = all.includes("WHAT YOU REMEMBER")
			? " I remember your promise about scouting. MEMORY_RECALLED."
			: "";
		const summary = all.includes("EARLIER IN THIS CONVERSATION")
			? " SUMMARY_USED."
			: "";
		out = JSON.stringify({
			mode: "reply",
			lookups: [],
			dialogue: `Here's where we stand, boss. I'm looking at ${facts} lines of reports.${remembers}${summary} Want me to dig into anything?`,
			tone: "calm",
			proposedActions: [],
			commitments: [],
			memoryNotes: [],
		});
	}

	const slow = gm.includes("SLOW") ? 400 : 25;
	if (r.stream === false) {
		return json({
			model: r.model,
			message: { role: "assistant", content: out },
			done: true,
			prompt_eval_count: Math.round(all.length / 4),
			eval_count: Math.round(out.length / 4),
		});
	}
	res.setHeader("Content-Type", "application/x-ndjson");
	for (let i = 0; i < out.length; i += 12) {
		if (res.destroyed) return;
		res.write(
			JSON.stringify({
				model: r.model,
				message: { role: "assistant", content: out.slice(i, i + 12) },
				done: false,
			}) + "\n",
		);
		await sleep(slow);
	}
	res.end(
		JSON.stringify({
			model: r.model,
			message: { role: "assistant", content: "" },
			done: true,
			done_reason: "stop",
			prompt_eval_count: Math.round(all.length / 4),
			eval_count: Math.round(out.length / 4),
		}) + "\n",
	);
});
server.listen(11434, () => console.log("fake ollama on 11434"));
