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

- Phase 2 first version complete: talk to your coach, owner, players and every other GM (meet, call or text).
  Characters have their own personalities, goals and limits on what they know. Relationships (trust, respect,
  rapport) change only through fixed events, and promises you make about budgets, minutes and extensions are checked
  against the real game.

## Verified

- Type check, lint and RPG unit tests pass.
- End-to-end in a real browser against a stand-in Ollama server: 20 of 20 core checks and 13 of 13 Phase 2 checks
  (see TESTING_STRATEGY.md).

## Real-model test (Josh's laptop, qwen3:8b, 2026-12-16)

- Chat works with real team data, about 10 seconds per reply.
- Fixed after the test: false promises from questions, a missed real promise, and repeated points.
- The Claude desktop app's built-in browser can't run the game; Chrome and Edge work.

## Next

- Josh: try Phase 2 on the laptop with qwen3:8b (talk to the coach, a player, another GM; make a budget promise and
  keep it).
- Phase 3: conversational trade negotiations (the engine values and validates; characters voice it). See
  DEVELOPMENT_ROADMAP.md.
