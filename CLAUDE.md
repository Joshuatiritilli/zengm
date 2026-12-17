# Basketball Franchise RPG (built on ZenGM Basketball GM)

A private, single-player basketball franchise management RPG. ZenGM's Basketball GM is the simulation engine (the
"objective reality"); a language model plays the people in the world (the "subjective human experience"). The full
vision is in `docs/rpg/GAME_DESIGN.md`. Current progress is in `docs/rpg/CURRENT_STATUS.md`.

## Read first

| Need                               | Document                                                                                                                                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| What we are building               | `docs/rpg/GAME_DESIGN.md` (master spec, do not edit except to record approved changes)                                                              |
| Where things stand                 | `docs/rpg/CURRENT_STATUS.md` (update after every milestone)                                                                                         |
| How the code fits together         | `docs/rpg/ARCHITECTURE.md`                                                                                                                          |
| What ZenGM already does, and where | `docs/rpg/ZENGM_INTEGRATION.md`                                                                                                                     |
| Phases and next steps              | `docs/rpg/DEVELOPMENT_ROADMAP.md`                                                                                                                   |
| AI bridge, keys, models            | `docs/rpg/AI_PROVIDER.md`                                                                                                                           |
| Tools the AI can call              | `docs/rpg/GAME_STATE_API.md`                                                                                                                        |
| RPG save data                      | `docs/rpg/DATABASE_SCHEMA.md`                                                                                                                       |
| Running it locally                 | `docs/rpg/SETUP.md`                                                                                                                                 |
| Other engines (planned)            | `CHARACTER_SYSTEM.md`, `MEMORY_SYSTEM.md`, `NARRATIVE_ENGINE.md`, `COMMERCIAL_ENGINE.md`, `FINANCIAL_MODEL.md`, `COACHING_ENGINE.md` in `docs/rpg/` |
| Tests                              | `docs/rpg/TESTING_STRATEGY.md`                                                                                                                      |
| RPG change log                     | `docs/rpg/CHANGELOG.md` (the root `CHANGELOG.md` is ZenGM's own, leave it alone)                                                                    |

## Commands

- Node 24 and pnpm 12 are required. `pnpm install`, then `node --run dev` serves the game at http://localhost:3000.
- `node --run lint` (ESLint + TypeScript), `node --run test` (Vitest). Quick checks:
  `npx tsc --noEmit -p tsconfig.web.json`, `npx vitest --run src/worker/core/rpg`.
- Format with `npx oxfmt <files>`.

## Where RPG code lives

- `src/worker/core/rpg/`: engines that run in the game worker: character registry (`characters.ts`), conversations,
  relationships (`relationships.ts`), promise follow-through (`commitments.ts`), promise grounding (`grounding.ts`), trades (`trades.ts`, `tradeTalk.ts`),
  game-state API, RPG database.
- `src/worker/api/rpg.ts`: functions the UI calls with `toWorker("rpg", ...)`.
- `src/worker/views/executiveOffice.ts` + `src/ui/views/ExecutiveOffice/`: the Executive Office screen.
- `src/common/rpgTypes.ts`: types shared by worker and UI.
- `tools/lib/rpg/`: local AI bridge inside the dev server (`bridge.ts`), settings (`settings.ts`, saved to the
  gitignored `.rpg-ai-settings.json`) and provider adapters (`providers/`). The only code that sees API keys.
- `src/worker/core/rpg/ai/`: provider-neutral AI client, JSON protocol and context budgeting. `facts.ts` and
  `memory.ts` build each prompt's game facts and character memories.
- `src/ui/views/AiSettings.tsx`: AI Settings page (`/settings/ai`).
- `tools/rpg-test/`: stand-in Ollama server and end-to-end script (see TESTING_STRATEGY.md).
- Touch points in ZenGM files are small and marked with "Franchise RPG" comments: `tools/lib/server.ts`,
  `src/worker/api/index.ts`, `src/worker/core/league/remove.ts`, `src/ui/util/routeInfos.ts`, `src/ui/util/menuItems.tsx`,
  `src/ui/views/index.ts`, `src/worker/views/index.ts`.

## Rules

1. ZenGM is the source of truth for basketball, contracts, trades, finances and rules. Extend it; don't re-implement it
   without a documented reason.
2. The language model never decides authoritative outcomes. It proposes; validated game code decides and records.
   Model output is untrusted input: validate it (see `ai/protocol.ts`), and check its claims against the
   actual words or game state (see `grounding.ts` for promises).
3. Never commit API keys. Keys live in `.rpg-ai-settings.json` or `.env.rpg` (both gitignored) and are read only by
   `tools/lib/rpg/`. The browser never receives a key.
4. Keep the game playable at every milestone, and verify features in the real game in a browser, not only in tests.
5. RPG data lives in its own IndexedDB database per league (`rpg-league{lid}`). Schema changes need a new entry in
   `migrations` in `src/worker/core/rpg/db.ts`. Don't change ZenGM's `LEAGUE_DATABASE_VERSION` unless unavoidable.
6. Keep changes to ZenGM's own files minimal and marked, so upstream updates can still be merged.
7. Characters only see what they would plausibly know. Ratings given to the AI are fuzzed like the normal UI.
8. Zero cost by default: free local Ollama (qwen3:8b, 4096 context) is the default. Never add a mandatory paid call, a
   paid fallback, or paid use without the player's explicit authorization. Keep gameplay provider-neutral (JSON
   protocol, no native tool calling) and prompts small (budgets in `ai/context.ts`). The engine decides outcomes;
   the model only voices them.
9. Write tests for consequential mechanics. Don't present unfinished or mock functionality as complete.
10. Ask the project owner (Josh, not a developer) only about decisions that change gameplay or need his accounts.
    Report in plain, brief language. Make technical decisions independently and document them here or in `docs/rpg/`.
11. License: ZenGM's license allows viewing, editing, running a private local copy, and sharing source. Never host the
    game for others or package it for distribution.
12. Update `docs/rpg/CURRENT_STATUS.md`, `docs/rpg/CHANGELOG.md` and the roadmap after each milestone.
