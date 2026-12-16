// Franchise RPG test harness (dev only, not part of the game). See docs/rpg/TESTING_STRATEGY.md.
const { chromium } = require("playwright");
const BASE = "http://localhost:3000";
const results = [];
const check = (name, ok, extra = "") => {
	results.push(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`);
	console.log(results.at(-1));
};
(async () => {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: { width: 1400, height: 950 },
		deviceScaleFactor: 1,
	});
	page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
	await page.goto(`${BASE}/new_league`);
	await page.getByRole("button", { name: /Create League/i }).click();
	await page.waitForURL(/\/l\/\d+/, { timeout: 120000 });
	const lid = page.url().match(/\/l\/(\d+)/)[1];
	await page.waitForTimeout(1500);
	await page.evaluate(() =>
		self.bbgm.toWorker("playMenu", "untilRegularSeason", undefined),
	);
	await page.waitForTimeout(3000);
	const office = `${BASE}/l/${lid}/executive_office`;
	await page.goto(office);
	await page.waitForSelector("textarea:not([disabled])", { timeout: 30000 });

	const bubbles = () =>
		page.$$eval(".bg-body-tertiary.border", (els) =>
			els.map((e) => e.innerText),
		);
	const idle = () =>
		page.waitForSelector("button:has-text('Cancel')", {
			state: "detached",
			timeout: 60000,
		});
	const send = async (text) => {
		await idle();
		await page.fill("textarea", text);
		await page.keyboard.press("Enter");
	};
	const waitText = async (t, timeout = 60000) => {
		await page.waitForSelector(`text=${t}`, { timeout });
		await idle();
		await page.waitForTimeout(300);
	};

	// 1. Basic streamed reply
	await send("Give me the lay of the land. Where do we stand?");
	let sawPartial = false;
	for (let i = 0; i < 60; i++) {
		const s = await page.evaluate(() => document.body.innerText);
		if (s.includes("Here's where we stand") && s.includes("Cancel")) {
			sawPartial = true;
			break;
		}
		await page.waitForTimeout(50);
	}
	await waitText("Want me to dig into anything?");
	check("streamed text shown while writing", sawPartial);
	const b1 = (await bubbles()).at(-1);
	check(
		"reply shows model and time",
		/qwen3:8b, \d/.test(b1),
		JSON.stringify(b1.slice(-60)),
	);
	await page.screenshot({ path: "./local-reply.png" });

	// 1b. A question must not be recorded as a promise
	await send(
		"Who is our best player, and should we try to extend his contract?",
	);
	await waitText("QUESTION_ANSWERED");
	check(
		"question not recorded as a promise",
		!(await page.content()).includes("Your promise"),
	);

	// 2. Promise -> commitment + memory
	await send("PROMISE: I will raise the scouting budget before the draft.");
	await waitText("PROMISE_NOTED");
	check(
		"commitment badge shown",
		(await page.content()).includes("Your promise"),
	);
	await page
		.waitForSelector("text=the game will check", { timeout: 10000 })
		.catch(() => {});
	check(
		"promise listed in the promises panel",
		(await page.evaluate(() => document.body.innerText)).includes(
			"the game will check",
		),
	);

	// 3. New conversation recalls memory (separate conversation, same character)
	await page.getByRole("button", { name: "New", exact: true }).click();
	await send("What's on your mind about scouting?");
	await waitText("MEMORY_RECALLED");
	check("memory recalled in a new conversation", true);

	// 4. Invalid JSON -> corrective retry
	await send("BADJSON please answer");
	await waitText("FIXED_AFTER_RETRY");
	const b4 = (await bubbles()).at(-1);
	check(
		"invalid output retried and recovered",
		b4.includes("FIXED_AFTER_RETRY"),
	);

	// 5. Lookup round, with an invented player rejected by the game
	await send("LOOKUP the standings and that guy");
	await waitText("LOOKUP_ANSWERED");
	const b5 = (await bubbles()).at(-1);
	check(
		"lookup answered from game data",
		b5.includes("Checked 2 reports"),
		JSON.stringify(b5.slice(0, 200)),
	);

	// 6. Cancel
	await send("SLOW tell me everything about our finances");
	await page.waitForSelector("button:has-text('Cancel')", { timeout: 10000 });
	await page.waitForTimeout(1200);
	await page.click("button:has-text('Cancel')");
	await page.waitForSelector("button:has-text('Cancel')", {
		state: "detached",
		timeout: 10000,
	});
	const draft = await page.inputValue("textarea");
	check(
		"cancel restores the message and saves nothing",
		draft.includes("SLOW tell me everything"),
		JSON.stringify(draft),
	);
	await page.fill("textarea", "");

	// 7. Regenerate
	const before = (await bubbles()).length;
	await page.click("button:has-text('Regenerate')");
	await page.waitForSelector("button:has-text('Regenerate')", {
		timeout: 60000,
	});
	const after = await bubbles();
	check(
		"regenerate replaces the last reply",
		after.length === before && after.at(-1).includes("LOOKUP_ANSWERED"),
		`${before} -> ${after.length}`,
	);

	// 8. Long conversation -> summary
	const long = "Let me explain my thinking in detail. ".repeat(28);
	for (let i = 0; i < 4; i++) {
		await send(`${long} Point ${i}.`);
		await page.waitForFunction(
			(n) => document.querySelectorAll(".bg-body-tertiary.border").length >= n,
			before + i + 1,
			{ timeout: 60000 },
		);
		await page.waitForSelector("textarea:not([disabled])");
		await page.waitForTimeout(1500);
	}
	await send("Recap please.");
	await waitText("SUMMARY_USED", 60000)
		.then(() => check("old messages summarized and used", true))
		.catch(() => check("old messages summarized and used", false));

	// 9. Ollama goes down: clear error, game keeps working, reconnect
	await fetch("http://localhost:11434/__down");
	await send("Are you there?");
	await page.waitForSelector(".alert-danger", { timeout: 30000 });
	const err = await page.innerText(".alert-danger");
	check(
		"clear error when Ollama is down",
		/Ollama|reach|connect/i.test(err),
		JSON.stringify(err),
	);
	check(
		"AI notice shown",
		(await page.evaluate(() => document.body.innerText)).includes(
			"Everything else in the game keeps working",
		),
	);
	await page.screenshot({ path: "./local-offline.png" });
	await page.goto(`${BASE}/l/${lid}/roster`);
	await page.waitForSelector("text=Roster", { timeout: 20000 });
	check("game still works without AI (roster page)", true);
	await page.goto(office);
	await fetch("http://localhost:11434/__up");
	await page.click("button:has-text('Check again')").catch(() => {});
	await page.waitForSelector("textarea:not([disabled])", { timeout: 20000 });
	await send("Back online?");
	await waitText("Want me to dig into anything?");
	check("reconnects and resumes", true);

	// 10. AI settings page
	await page.goto(`${BASE}/settings/ai`);
	await page.waitForSelector("text=Connected", { timeout: 20000 });
	await page.screenshot({ path: "./ai-settings.png", fullPage: true });
	await page.click("button:has-text('Test connection')");
	await page.waitForSelector("text=with valid JSON", { timeout: 20000 });
	check("connection test passes", true);
	await page.selectOption("select >> nth=0", "openai");
	await page.click("button:has-text('Save settings')");
	await page.waitForSelector("text=costs money per request", {
		timeout: 20000,
	});
	check("paid provider blocked until authorized", true);
	await page.goto(office);
	await page.waitForSelector("text=AI conversations are paused", {
		timeout: 20000,
	});
	check("office shows paid-provider block", await page.isDisabled("textarea"));
	const direct = await page.evaluate(async () => {
		const r = await fetch("/api/rpg/v1/generate", {
			method: "POST",
			headers: { "Content-Type": "application/json", "X-RPG-Client": "1" },
			body: JSON.stringify({
				task: "dialogue",
				messages: [{ role: "user", content: "hi" }],
			}),
		});
		return r.status;
	});
	check("bridge refuses paid generation", direct === 403, String(direct));
	await page.goto(`${BASE}/settings/ai`);
	await page.waitForSelector("text=Presets");
	await page.click("button:has-text('Balanced')");
	await page.waitForTimeout(500);
	await page.selectOption("select >> nth=0", "ollama");
	await page.fill("input[list=rpg-ai-models]", "qwen3:8b");
	await page.click("button:has-text('Save settings')");
	await page.waitForSelector("text=Connected", { timeout: 20000 });
	check("switched back to Ollama", true);

	await browser.close();
	console.log("\n" + results.join("\n"));
})().catch(async (e) => {
	console.error("FAIL", e);
	console.log(results.join("\n"));
	process.exit(1);
});
