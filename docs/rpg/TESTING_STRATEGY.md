# Testing Strategy

- Unit tests (Vitest, `*.test.ts` next to the code). Run RPG tests:
  `npx vitest --run --project basketball src/worker/core/rpg`. Current: JSON protocol parsing and validation
  (`ai/protocol.test.ts`), context budgeting (`ai/context.test.ts`), promise grounding and repetition with the cases
  from the first laptop test (`grounding.test.ts`).
- Run the e2e script from outside the repo folder (or with the system Playwright), because the repo pins a different
  Playwright version than the preinstalled browser.
- Type and lint checks: `node --run lint`.
- End-to-end in a real browser with a stand-in Ollama server (no model download needed):
  1. `node tools/rpg-test/fakeOllama.mjs` (listens on 11434; `/__down` and `/__up` simulate Ollama stopping).
  2. `node --run dev`
  3. `node tools/rpg-test/e2e.cjs`
     It checks 20 things: streamed text, a question not recorded as a promise, model/time shown, commitments, memory saved and recalled in a new conversation,
     invalid JSON recovered by retry, a lookup round including rejection of an invented player, cancel (nothing saved,
     text restored), regenerate, summaries in a long conversation, Ollama down (clear message, rest of the game works,
     reconnect), AI Settings connection test, paid provider blocked in the UI and at the bridge (HTTP 403).
- Manual check with a real local model before each milestone is called done.
- Planned: multi-season automated simulations for balance (Phases 6+, 10), save migration tests for each RPG schema
  version, long-career memory consistency tests (Phase 11).
