# Franchise RPG Change Log

ZenGM's own change log is the root `CHANGELOG.md`. This file covers RPG work only.

## 2026-12-15: Phase 0 and Phase 1 (first version)

- Project documentation set (CLAUDE.md, docs/rpg/*).
- Local AI bridge in the dev server (`tools/lib/rpgBridge.ts`), key in `.env.rpg`.
- RPG database per league with migrations.
- Read-only game-state API with 9 tools.
- Assistant GM character with hidden personality.
- Conversation engine with tool loop, structured validated replies, rollback and usage tracking.
- Executive Office page (briefing dashboard and Assistant GM chat), linked in the main menu.
