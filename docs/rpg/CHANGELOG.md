# Franchise RPG Change Log

ZenGM's own change log is the root `CHANGELOG.md`. This file covers RPG work only.

## 2026-12-17: Advice instead of "let me check" (from Josh's free agent chat)

- Characters asked for advice now give a specific recommendation with names and numbers, and never promise to check
  something later (two new prompt rules).
- If a reply still defers ("let me look up their stats", "let's compare them"), the game pulls the facts the reply is
  about and asks for the actual answer, once (`isDeferral` in `grounding.ts`).
- Facts are gathered for the last few messages too, so follow-ups like "go ahead" keep the players and topic being
  discussed.
- Skill tags are written out in words ("three-point shooter", "rebounder"), and free agent lines include skills and
  stats, so characters describe players from the data instead of guessing.
- Checked on qwen3:8b with a stand-in prompt: replies name players, skills, asking contracts and a pick.

## 2026-12-16: Stay inside this league (real names, fictional teams, multiple leagues)

- Characters were bringing up the real NBA from what the AI model learned in training (the AI never searches the
  internet; the default local Ollama model runs fully offline).
- Every prompt names the current league and season and says this league is its own world: players may have real names,
  but their teams, contracts and stats come only from GAME FACTS; teams are real cities with fictional names.
- One corrective retry (`grounding.ts`) when a reply mentions people not in this league (`findUnknownNames`), real NBA
  team names (`findWrongTeamNames`), well-known real-world names or the NBA itself (`findOffWorldMentions`), or puts a
  league player on the wrong team (`findTeamMismatches`, which tells the model the player's actual team).
- Each league keeps its own RPG database. New: every AI request is tied to the league loaded when it started; if the
  player switches leagues before the reply arrives, the reply is dropped and the turn rolled back in its own league.

## 2026-12-16: Free agents vs trades, realistic asks (from Josh's play session)

- New read-only query `get_free_agents` (asking contracts, affordable or not under ZenGM's cap rules).
- Every player in a prompt is labeled: on your team, free agent (can be signed), on another team (requires a trade),
  or draft prospect. Other teams' rosters are labeled as requiring a trade. New lookup type `freeagents`.
- Staff and owner get a "what your team can realistically do" section computed by the game: cap space and signing
  rules, roster spots, trade assets, and how rarely stars are traded. Prompt rule: only ask for achievable moves.

## 2026-12-16: Roadmap

- Added Phase 3.5, Basketball staff (hire, pay and fire coaches and scouts, with effects through ZenGM budget levels).

## 2026-12-16: Phase 2 (characters, relationships, promise follow-through)

- Talk to anyone: Assistant GM, head coach, owner, every player on the roster, and the GM of every other team, in
  person, by phone or by text.
- Characters created on demand with hidden traits, motivations and backgrounds; players linked to ZenGM players.
- Knowledge boundaries: other GMs and players don't see the team's private finances or owner mood.
- Directional relationships (trust, respect, rapport) with fixed, capped changes; shown in plain words.
- Promise follow-through: budget, minutes and extension promises are checked against the real game; kept and broken
  promises change relationships and become lasting memories. Promises panel in the office.
- RPG database v3 (`relationships`). New unit tests (commitments, relationships) and a Phase 2 end-to-end script.

## 2026-12-16: Fixes from the first real-laptop test (qwen3:8b)

- Promises are checked against the actual words (`grounding.ts`): questions are no longer recorded as promises, and a
  clear player promise ("I'll get you more scouting budget before the draft") is recorded even if the model misses it.
- Repetition check: a reply that mostly restates earlier replies gets one corrective retry. Prompt rules tightened.
- Duplicate-promise check only compares against open promises by the same person.

## 2026-12-16: Free local AI (Ollama) by default

- AI service rebuilt around providers: Ollama (default, qwen3:8b), LM Studio, custom OpenAI-compatible, and optional
  paid OpenAI, Gemini, Groq, OpenRouter, Anthropic. No paid use without explicit authorization; no paid fallback.
- AI Settings page (`/settings/ai`): status, connection test, presets (Performance, Balanced, Quality, Custom), model
  list, server address, keys, performance and task settings, usage stats.
- Conversation engine for small models: game-gathered facts, JSON protocol with one lookup round, corrective retries,
  token budgets, character memories and promises, background conversation summaries.
- Executive Office: streaming replies, cancel, regenerate, clear offline notice with "Check again".
- RPG database v2: `memories` store.
- Unit tests for protocol and context; end-to-end harness with a stand-in Ollama (`tools/rpg-test/`).

## 2026-12-15: Phase 0 and Phase 1 (first version)

- Project documentation set (CLAUDE.md, docs/rpg/*).
- Local AI bridge in the dev server (`tools/lib/rpgBridge.ts`), key in `.env.rpg`.
- RPG database per league with migrations.
- Read-only game-state API with 9 tools.
- Assistant GM character with hidden personality.
- Conversation engine with tool loop, structured validated replies, rollback and usage tracking.
- Executive Office page (briefing dashboard and Assistant GM chat), linked in the main menu.
