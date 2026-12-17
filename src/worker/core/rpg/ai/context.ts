// Franchise RPG: context budgeting. Local models have small context windows (4096 tokens by default), so every
// prompt is assembled from prioritized sections that are trimmed to fit, instead of sending whole histories.

// Rough token estimate. English text averages about 4 characters per token; numbers and punctuation-heavy game data
// tokenizes worse, so 3.5 keeps estimates on the safe side.
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

// Trim text to fit a token budget, cutting at a line break when possible
export const trimToTokens = (text: string, maxTokens: number) => {
	if (estimateTokens(text) <= maxTokens) {
		return text;
	}
	const maxChars = Math.max(0, Math.floor(maxTokens * 3.5) - 3);
	const cut = text.slice(0, maxChars);
	const lastBreak = cut.lastIndexOf("\n");
	return `${lastBreak > maxChars * 0.6 ? cut.slice(0, lastBreak) : cut}...`;
};

// Remove repeated lines (the same fact gathered by two lookups, for example)
export const dedupeLines = (lines: string[]) => {
	const seen = new Set<string>();
	const output = [];
	for (const line of lines) {
		const key = line.trim().toLowerCase();
		if (key !== "" && !seen.has(key)) {
			seen.add(key);
			output.push(line);
		}
	}
	return output;
};

export type ContextBudget = {
	total: number;
	system: number;
	facts: number;
	memories: number;
	summary: number;
	history: number;
};

// Split the prompt budget. Response tokens and a safety margin come off the top. The system prompt and the player's
// message are fixed costs; the rest is shared out by priority, with conversation history getting whatever is left.
export const planBudget = ({
	contextWindow,
	maxResponseTokens,
	systemTokens,
	userTokens,
}: {
	contextWindow: number;
	maxResponseTokens: number;
	systemTokens: number;
	userTokens: number;
}): ContextBudget => {
	const margin = Math.max(100, Math.round(contextWindow * 0.05));
	const total = Math.max(
		600,
		contextWindow - maxResponseTokens - margin - systemTokens - userTokens,
	);
	const facts = Math.round(total * 0.4);
	const memories = Math.round(total * 0.12);
	const summary = Math.round(total * 0.1);
	return {
		total,
		system: systemTokens,
		facts,
		memories,
		summary,
		history: total - facts - memories - summary,
	};
};

// Pick the most recent messages that fit
export const fitRecentMessages = <T extends { text: string }>(
	messages: T[],
	maxTokens: number,
) => {
	const output: T[] = [];
	let used = 0;
	for (let i = messages.length - 1; i >= 0; i--) {
		const cost = estimateTokens(messages[i]!.text) + 4;
		if (used + cost > maxTokens) {
			break;
		}
		used += cost;
		output.unshift(messages[i]!);
	}
	return { messages: output, tokens: used };
};
