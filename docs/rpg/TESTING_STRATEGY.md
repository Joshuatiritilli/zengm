# Testing Strategy

- Unit tests (Vitest, `*.test.ts` next to the code). Run RPG tests: `npx vitest --run src/worker/core/rpg`.
  Current: structured reply validation (`structuredReply.test.ts`).
- Type and lint checks: `node --run lint`.
- End-to-end in a real browser (Playwright) with a stand-in AI server pointed to by `ANTHROPIC_BASE_URL`. The stand-in
  returns tool calls and then a structured reply built from the tool results, which proves real game data flows through
  the whole loop. Checked in Phase 1: new league, chat, tool calls, persistence after reload, second turn, regular
  season dashboard, all 9 tools including error cases. (The script lives outside the repo for now; add it to the repo
  when an RPG e2e folder is set up.)
- Manual check with a real API key before each milestone is called done.
- Planned: multi-season automated simulations for balance (Phases 6+, 10), save migration tests for each RPG schema
  version, long-career memory consistency tests (Phase 11).
