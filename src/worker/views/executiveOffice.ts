// Franchise RPG: Executive Office dashboard data. Reuses the read-only game-state API so the dashboard and the
// Assistant GM always see the same facts.
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";
import { defineView } from "../util/defineView.ts";
import { runGameStateTool } from "../core/rpg/index.ts";

const run = async (name: string, input: Record<string, unknown> = {}) => {
	const { ok, result } = await runGameStateTool(name, input);
	return ok ? (result as any) : undefined;
};

export default defineView({
	id: "executiveOffice",
	load: async ({ updateEvents }) => {
		if (
			updateEvents.has("firstRun") ||
			updateEvents.has("gameSim") ||
			updateEvents.has("playerMovement") ||
			updateEvents.has("newPhase") ||
			updateEvents.has("gameAttributes")
		) {
			const overview = await run("get_league_overview");
			const schedule = await run("get_schedule", {
				numUpcoming: 3,
				numRecent: 5,
			});
			const finances = await run("get_team_finances");
			const news = await run("get_league_news", { limit: 6 });
			const messages = await idb.merged.messages.getAll();
			const unreadMessages = messages.filter((m) => !m.read).length;

			return {
				userTid: g.get("userTid"),
				overview: overview as
					| {
							date: string;
							userTeam: string;
							standing?: string;
							payroll: string;
							salaryCap: string;
							capSpace: string;
							luxuryTaxLine: string;
							luxuryTaxBill: string;
							tradeDeadline: string;
					  }
					| undefined,
				upcoming: (schedule?.upcoming ?? []) as string[],
				recentResults: (schedule?.recentResults ?? []) as string[],
				finances: finances as
					| {
							totalRevenue: string;
							totalExpenses: string;
							profit: string;
							cash: string;
							ownerMood?: { wins: number; playoffs: number; money: number };
					  }
					| undefined,
				news: (news?.news ?? []) as string[],
				unreadMessages,
			};
		}
	},
});
