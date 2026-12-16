# Franchise RPG Change Log

ZenGM's own change log is the root `CHANGELOG.md`. This file covers RPG work only.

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
