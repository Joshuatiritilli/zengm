// Franchise RPG: AI Settings page. The settings live in the local AI bridge (dev server), which the page talks to
// directly, so the worker view has nothing to load.
import { defineView } from "../util/defineView.ts";

export default defineView({
	id: "aiSettings",
	load: ({ updateEvents }) => {
		if (updateEvents.has("firstRun")) {
			return {};
		}
	},
});
