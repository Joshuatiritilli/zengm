# Current Status

Last updated: 2026-12-16

## Where we are

- Phase 0 complete: fork runs, architecture assessed, docs in place.
- Phase 1 complete: Executive Office page with a persistent Assistant GM you can talk to in plain language, backed by
  real league data.
- Local AI update complete: the game now uses a free model on the player's computer (Ollama, qwen3:8b) by default.
  Paid providers are optional and blocked unless explicitly authorized. New AI Settings page. Conversations stream,
  can be cancelled and regenerated, remember promises and preferences across conversations, and stay within a 4K
  context window through budgets and summaries.

## Verified

- Type check, lint and RPG unit tests pass.
- End-to-end in a real browser against a stand-in Ollama server: 20 of 20 checks (see TESTING_STRATEGY.md).

## Real-model test (Josh's laptop, qwen3:8b, 2026-12-16)

- Chat works with real team data, about 10 seconds per reply.
- Fixed after the test: false promises from questions, a missed real promise, and repeated points.
- The Claude desktop app's built-in browser can't run the game; Chrome and Edge work.

## Next

Phase 2: more characters (head coach, owner, rival GMs), relationships, promise tracking against real game events.
See DEVELOPMENT_ROADMAP.md.
