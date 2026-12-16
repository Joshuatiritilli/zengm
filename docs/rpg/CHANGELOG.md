# Franchise RPG Change Log

ZenGM's own change log is the root `CHANGELOG.md`. This file covers RPG work only.

## 2026-12-16: Characters stay inside the league

- Characters were bringing up the real NBA from what the AI model learned in training. The AI never searches the
  internet; with the default local Ollama model it runs fully offline.
- Leagues often use real player names on shuffled rosters. The prompt now names the loaded league and season, and says
  names may match real people but only this league's rosters, stats and careers count.
- One corrective retry (`grounding.ts`) when a reply names real-world NBA teams, players or the NBA itself that aren't
  in the league (`findOffWorldMentions`), or puts a league player on the wrong team, such as his real-world team
  (`findTeamMismatches`). The retry tells the model the player's actual team.
- Multiple leagues: every AI request is tied to the league that was loaded when it started. If the player switches
  leagues before the reply arrives, the reply is dropped and the turn rolled back in its own league, so nothing is read
  from or saved into the wrong league.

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
