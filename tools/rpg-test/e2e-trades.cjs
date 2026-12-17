// Phase 3 end to end: trade negotiations with another team's GM, against the stand-in Ollama (fakeOllama.mjs).
// Run from a folder with the system Playwright (see docs/rpg/TESTING_STRATEGY.md).
const { chromium } = require("playwright");
const fs = require("node:fs");

const BASE = process.env.BASE ?? "http://localhost:3000";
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
		viewport: { width: 1400, height: 1100 },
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
	await page.goto(`${BASE}/l/${lid}/executive_office`);
	await page.waitForSelector("textarea:not([disabled])", { timeout: 30000 });

	const idle = () =>
		page.waitForSelector("button:has-text('Cancel')", {
			state: "detached",
			timeout: 60000,
		});
	const waitText = async (t) => {
		await page.waitForSelector(`text=${t}`, { timeout: 60000 });
		await idle();
		await page.waitForTimeout(300);
	};

	// Pick the first other team's GM
	await page.waitForSelector("#rpg-contact optgroup", { state: "attached" });
	const gmId = await page.$eval(
		"#rpg-contact optgroup[label='Other GMs'] option",
		(o) => o.value,
	);
	await page.selectOption("#rpg-contact", gmId);
	await page.waitForSelector("[data-testid=trade-builder]", { timeout: 15000 });
	check("trade card shown for another team's GM", true);

	const give = (i) => page.locator("input[id^='trade-give-player-']").nth(i);
	const get = (i) => page.locator("input[id^='trade-get-player-']").nth(i);
	const label = async (input) =>
		page.innerText(`label[for='${await input.getAttribute("id")}']`);

	// 1) A gift: my first-round pick for nothing (no salary involved). The engine should accept.
	const pick = page.locator("input[id^='trade-give-pick-']").first();
	const pickLabel = await label(pick);
	await pick.check();
	await page.getByRole("button", { name: "Propose trade" }).click();
	await waitText("DECISION_");
	const body1 = await page.innerText("body");
	check(
		"GM voices the engine's yes",
		body1.includes("DECISION_ACCEPT") && body1.includes("They accept"),
	);
	check(
		"decision reached the prompt",
		fs.readFileSync(LOG, "utf8").includes("Your team's decision: ACCEPT"),
	);
	await page.getByRole("button", { name: "Make this trade" }).click();
	await page.waitForSelector("[data-testid=trade-notice]", { timeout: 15000 });
	check(
		"trade executed after approval",
		(await page.innerText("[data-testid=trade-notice]")).includes(
			"Trade completed",
		),
	);
	const theirPicks = await page.$$eval("label[for^='trade-get-pick-']", (els) =>
		els.map((e) => e.textContent),
	);
	check(
		"pick moved to the other team in ZenGM",
		theirPicks.filter((l) => l === pickLabel).length >= 1,
		pickLabel,
	);

	// 2) Way-off offer: ask for their first-round pick for nothing. Rejected, no button to force it.
	await page.locator("input[id^='trade-get-pick-']").first().check();
	await page.getByRole("button", { name: "Propose trade" }).click();
	await page.waitForFunction(
		() => document.querySelectorAll("[data-testid=trade-result]").length >= 2,
		undefined,
		{ timeout: 60000 },
	);
	await idle();
	const results2 = await page.$$eval("[data-testid=trade-result]", (els) =>
		els.map((e) => e.textContent),
	);
	const last = results2.at(-1);
	check(
		"lowball rejected by the engine",
		/They say no|Way off|Close, but no/.test(last),
		last.slice(0, 80),
	);
	check("no way to make a rejected trade", !/Make this trade/.test(last));

	// 3) The GM's words have to match: a model that says yes to a rejected deal is corrected
	await get(0)
		.check()
		.catch(() => {});
	await page.fill("input[placeholder^='Anything to say']", "SAYYES please");
	await page.getByRole("button", { name: "Propose trade" }).click();
	await waitText("VERDICT_FIXED");
	check(
		"GM can't agree to a deal the game rejected",
		!(await page.innerText("body")).includes("You've got a deal"),
	);

	// 4) Typing about players with the GM fills in the trade card
	await page.getByRole("button", { name: "Clear" }).click();
	const theirName = (await label(get(1))).split(",")[0];
	await page.fill("textarea", `Would you move ${theirName}?`);
	await page.keyboard.press("Enter");
	await idle();
	await page.waitForTimeout(1000);
	check("chat fills in the trade card", await get(1).isChecked(), theirName);

	// 5) A deal built on ZenGM's Trade screen: the office points to that GM and loads it
	const otherGms = await page.$$eval(
		"#rpg-contact optgroup[label='Other GMs'] option",
		(os) => os.map((o) => o.value),
	);
	const otherGm = otherGms[1];
	const otherBoard = await page.evaluate(
		(id) => self.bbgm.toWorker("rpg", "getTradeBoard", id),
		otherGm,
	);
	const theirPick = otherBoard.theirs.find((x) => x.kind === "pick");
	// What the player would do on ZenGM's Trade screen: ask that team for a pick
	await page.evaluate(
		({ userTid, tid, dpid }) =>
			self.bbgm.toWorker("main", "createTrade", [
				{
					tid: userTid,
					pids: [],
					dpids: [],
					pidsExcluded: [],
					dpidsExcluded: [],
				},
				{ tid, pids: [], dpids: [dpid], pidsExcluded: [], dpidsExcluded: [] },
			]),
		{ userTid: otherBoard.userTid, tid: otherBoard.tid, dpid: theirPick.id },
	);
	// Coming back to the office window shows the deal and whose GM to talk to
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await page.waitForSelector("[data-testid=trade-screen-deal]", {
		timeout: 15000,
	});
	check("office points to the Trade screen deal", true);
	await page.getByRole("button", { name: "Talk to their GM about it" }).click();
	await page.waitForSelector("[data-testid=trade-notice]", { timeout: 15000 });
	check(
		"trade card loaded from the Trade screen",
		(await page.isChecked(`#trade-get-pick-${theirPick.id}`)) &&
			(await page.innerText("[data-testid=trade-notice]")).includes(
				"Loaded your Trade screen deal",
			),
	);
	await page.fill("textarea", "What do you think of the deal I'm working on?");
	await page.keyboard.press("Enter");
	await idle();
	await page.waitForTimeout(500);
	check(
		"GM sees the Trade screen draft with the game's view",
		lastRequest().hasDraftDeal,
	);

	await page.screenshot({ path: "./phase3-trade.png", fullPage: true });
	await browser.close();
	console.log("\n" + results.join("\n"));
	process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})().catch((e) => {
	console.error("FAIL", e);
	console.log(results.join("\n"));
	process.exit(1);
});
