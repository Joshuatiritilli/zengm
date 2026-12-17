// Franchise RPG test harness (dev only, not part of the game). See docs/rpg/TESTING_STRATEGY.md.
// Phase 2: contacts, channels, knowledge boundaries, relationships and promise follow-through.
const { chromium } = require("playwright");
const fs = require("node:fs");
const BASE = "http://localhost:3000";
const LOG = process.env.FAKE_OLLAMA_LOG ?? "./ollama-requests.jsonl";
const results = [];
const check = (name, ok, extra = "") => {
	results.push(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`);
	console.log(results.at(-1));
};
const lastRequest = () => {
	const lines = fs.readFileSync(LOG, "utf8").trim().split("\n");
	return JSON.parse(lines.at(-1));
};
(async () => {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: { width: 1400, height: 1000 },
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
	const waitText = async (t) => {
		await page.waitForSelector(`text=${t}`, { timeout: 60000 });
		await idle();
		await page.waitForTimeout(300);
	};
	const choose = async (value) => {
		await page.selectOption("#rpg-contact", value);
		await page.waitForTimeout(800);
	};

	// Contacts
	await page.waitForSelector("#rpg-contact optgroup", { state: "attached" });
	const groups = await page.$$eval("#rpg-contact optgroup", (els) =>
		els.map((e) => `${e.label}:${e.children.length}`),
	);
	check(
		"contact list has staff, owner, players and other GMs",
		groups.length === 4,
		groups.join(", "),
	);
	check(
		"relationship shown in plain words",
		/Trust: \w/.test(await page.innerText("[data-testid=relationship]")),
	);

	// Head coach
	await choose("head-coach");
	await send("How is the rotation looking?");
	await waitText("Want me to dig into anything?");
	check(
		"head coach prompt",
		lastRequest().system.includes("Head Coach") &&
			lastRequest().system.includes("coach the"),
	);

	// Owner sees private finances and owner mood
	await choose("owner");
	await send("How are we doing?");
	await waitText("Want me to dig into anything?");
	check(
		"owner gets team finances",
		lastRequest().hasFinances && lastRequest().hasOwnerMood,
	);

	// A player, by text: no finances, text style
	const playerId = await page.$eval(
		"#rpg-contact optgroup[label='Your players'] option",
		(o) => o.value,
	);
	await choose(playerId);
	await page.selectOption("select[aria-label='How to talk']", "text");
	await send("What do you think about our finances and the owner's mood?");
	await waitText("Want me to dig into anything?");
	const pr = lastRequest();
	check("player can't see team finances", !pr.hasFinances && !pr.hasOwnerMood);
	check("text message style", pr.textChannel);
	const convTitle = await page
		.$eval(
			"select.form-select-sm:not(#rpg-contact) option:checked",
			(o) => o.textContent,
		)
		.catch(() => "");
	check(
		"conversation titled as texts",
		/Texts/.test(convTitle),
		JSON.stringify(convTitle),
	);

	// Rival GM: no owner mood for the user's team
	const gmId = await page.$eval(
		"#rpg-contact optgroup[label='Other GMs'] option",
		(o) => o.value,
	);
	await choose(gmId);
	await send("Let's talk finances and a trade.");
	await waitText("Want me to dig into anything?");
	const gr = lastRequest();
	check("rival GM sees no private owner mood", !gr.hasOwnerMood);
	check(
		"rival GM prompt protects their interests",
		gr.system.includes("another team"),
	);

	// Free agents vs players on other teams (Josh's report, talking to the head coach)
	await choose("head-coach");
	const rivalTeam = await page.$eval(
		"#rpg-contact optgroup[label='Other GMs'] option:last-child",
		(o) => o.textContent.replace(/ GM.*$/, ""),
	);
	await send(
		`Should we sign a free agent to add depth, or trade with ${rivalTeam} for someone?`,
	);
	await waitText("Want me to dig into anything?");
	const fr = lastRequest();
	check("free agents listed for the coach", fr.hasFreeAgents);
	check("other teams' players marked as needing a trade", fr.hasTradeStatus);
	check("coach told what the team can realistically do", fr.hasSituation);
	check("free agents marked affordable or not", fr.hasAffordability);

	// "Let me check" without checking: the game looks it up and asks again
	await send("DEFER which free agents should we sign?");
	await waitText("DEFER_RESOLVED");
	const deferBody = await page.innerText("body");
	check(
		"empty 'let me check' replaced by a real answer with the data",
		deferBody.includes("WITH_FA_DATA") && !deferBody.includes("Let me look up"),
	);
	// A follow-up with no topic words still gets the topic's facts
	await send("ok go ahead");
	await page.waitForTimeout(1500);
	check("follow-up keeps the free agent facts", lastRequest().hasFreeAgents);

	// Real-world names that aren't in this league get rewritten
	await send("REALNAMES who should we chase?");
	await waitText("NAMES_FIXED");
	check(
		"real-world names caught and rewritten",
		!(await page.innerText("body")).includes("LeBron"),
	);

	// Promise follow-through: scouting budget, checked by the game
	await choose("assistant-gm");
	await send("PROMISE: I will raise the scouting budget before the draft.");
	await waitText("PROMISE_NOTED");
	check(
		"promise listed as open and checkable",
		(await page.innerText("body")).includes("the game will check"),
	);
	await page.evaluate(() =>
		self.bbgm.toWorker("main", "updateBudget", {
			budgetLevels: {
				scouting: 100,
				coaching: Number.NaN,
				facilities: Number.NaN,
				health: Number.NaN,
				ticketPrice: Number.NaN,
			},
			adjustForInflation: false,
			autoTicketPrice: false,
		}),
	);
	// Navigate inside the app (a full reload would drop ZenGM's unsaved in-memory change in a dedicated worker)
	await page.click(
		"#left-menu a:has-text('Dashboard'), a:has-text('Dashboard') >> nth=0",
	);
	await page.waitForTimeout(1000);
	await page.click("a:has-text('Executive Office') >> nth=0");
	await page.waitForSelector("text=kept", { timeout: 20000 });
	const body = await page.innerText("body");
	check(
		"game detects the kept promise",
		/Promise to .* kept/.test(body) && body.includes("scouting budget raised"),
	);
	check(
		"promises panel shows it kept",
		(await page.innerText("body")).match(/kept\s*You to/) !== null,
	);
	await page.screenshot({ path: "./phase2-office.png" });

	// The character remembers it in the next conversation
	await page.getByRole("button", { name: "New", exact: true }).click();
	await send("Anything on your mind?");
	await waitText("Want me to dig into anything?");
	check("kept promise is remembered", lastRequest().keptMemory);

	await browser.close();
	console.log("\n" + results.join("\n"));
	process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})().catch((e) => {
	console.error("FAIL", e);
	console.log(results.join("\n"));
	process.exit(1);
});
