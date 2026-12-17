# Architecture and Technical Assessment

Status: Phase 0 assessment complete (December 2026). Baseline: upstream ZenGM commit `4c674d3` (Dec 13, 2026),
version 5.1.0, branch `master` of the fork.

## 1. ZenGM as it exists

ZenGM is a client-side TypeScript app. There is no game server: everything runs in the browser and is saved in
IndexedDB.

| Layer              | Location                                               | Notes                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI thread          | `src/ui/`                                              | React 19 + Bootstrap 5. Router in `src/ui/router`, views in `src/ui/views`, menus in `src/ui/util/menuItems.tsx`.                                                                                                                         |
| Game worker        | `src/worker/`                                          | All game logic and data access run in a (Shared)Worker. `src/worker/core/*` holds the engines (GameSim, trade, contract negotiation, draft, finances, season, phase, player development...).                                              |
| Shared code        | `src/common/`                                          | Types, constants, helpers used by both threads. Sport-specific files use suffixes like `.basketball.ts`.                                                                                                                                  |
| UI to worker calls | `src/ui/util/toWorker.ts` -> `src/worker/api/index.ts` | `toWorker(category, name, param)` calls a function in the worker's `api` object.                                                                                                                                                          |
| Views              | `src/worker/views/*.ts` + `src/ui/views/*`             | A view's data is loaded in the worker with `defineView`, rendered by the same-named UI component, and re-run on update events (`gameSim`, `playerMovement`, `newPhase`...). Routes in `src/ui/util/routeInfos.ts`.                        |
| Persistence        | `src/worker/db/`                                       | One IndexedDB database per league (`league{lid}`), plus a `meta` database. An in-memory `Cache` sits in front of the hot stores; `idb.merged` reads cache + DB. Schema version 75, migrations in `connectLeague.ts` and `db/migrations/`. |
| Game state         | `g` (`src/worker/util/g.ts`)                           | Game attributes (season, phase, userTid, salary cap, rules) loaded per league.                                                                                                                                                            |
| Build              | `tools/build`, `tools/watch`                           | Rolldown bundles `build/gen/ui.js` and `build/gen/worker.js`. `node --run dev` watches and serves.                                                                                                                                        |
| Dev server         | `tools/lib/server.ts`                                  | Tiny Node HTTP server serving `build/`. This is where the RPG's AI bridge is mounted.                                                                                                                                                     |

Important facts for the RPG:

- There are no calendar dates. Time is season + phase + schedule "day". The RPG uses season, phase and games played.
- Ratings shown to the user are "fuzzed" by scouting. AI characters get the same fuzzed view.
- The owner already has a mood (`ownerMood` on team seasons: wins, playoffs, money) and can fire the GM.
- Player mood exists (`moodComponents.ts`, `moodInfo.ts`, traits F/L/$/W from `genMoodTraits.ts`) and drives
  re-signing and free agency. The character engine should build on this, not replace it.
- Trades are validated and valued in `core/trade` (`processTrade`, `makeItWork`, `summary`) and AI valuation in
  `core/team/ValueChangeCalculator.ts`. Contract negotiation is in `core/contractNegotiation`.
- Team finances: revenues (ticket, merch, sponsor, national TV, local TV, luxury tax share), expenses (salary, luxury
  and minimum payroll tax, coaching, health, facilities, scouting), budget levels, cash. Amounts are thousands of
  dollars.

## 2. What the RPG adds

```
Browser (UI thread)                  Browser (game worker)                         Local dev server (Node)
-------------------                  ---------------------                         -----------------------
Executive Office screen   toWorker   api/rpg.ts                                    tools/lib/rpg/bridge.ts
 - briefing dashboard   ---------->   core/rpg/conversation.ts      fetch /api/rpg  - settings (.rpg-ai-settings.json)
 - Assistant GM chat                   - facts.ts (game facts)      ------------->  - request queue, stats
 - streaming / cancel /                - memory.ts (memories)       <- NDJSON ---   - paid-provider guard
   regenerate (polls getStream)        - ai/context.ts (budgets)                    - providers/ollama.ts (default)
AI Settings screen  ---- fetch ---->   - ai/protocol.ts (JSON)                      - providers/openaiCompatible.ts
                                       - ai/aiClient.ts                             - providers/anthropic.ts
                                     core/rpg/gameStateApi.ts (read-only queries over ZenGM state)
                                     core/rpg/characters.ts (persistent characters)
                                     core/rpg/db.ts (IndexedDB "rpg-league{lid}")
```

See AI_PROVIDER.md for the AI pipeline in detail.

### Engine map (spec section 3) and where each will live

| Engine                | Location                                                                            | Status                                                                        |
| --------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Basketball Simulation | ZenGM `core/GameSim.basketball`, `core/game`                                        | Reused as is                                                                  |
| League Management     | ZenGM `core/trade`, `contractNegotiation`, `draft`, `freeAgents`, `season`, `phase` | Reused; RPG wraps it with validated actions (Phase 3+)                        |
| Character             | `core/rpg/characters.ts`                                                            | Phase 1: Assistant GM only                                                    |
| Memory                | `core/rpg/memory.ts`, conversation summaries in `conversation.ts`                   | Notes and promises stored per character, retrieved by relevance and budget    |
| Narrative             | `core/rpg/` (planned `events/`)                                                     | Phase 4                                                                       |
| Decision              | `core/rpg/ai/protocol.ts`, planned `actions.ts`                                     | Replies validated; consequential actions from Phase 3                         |
| Coaching              | ZenGM GameSim extension                                                             | Phase 10 (highest technical risk)                                             |
| Commercial            | `core/rpg/commercial/`                                                              | Phase 6-7                                                                     |
| Corporate             | `core/rpg/corporate/`                                                               | Phase 8                                                                       |
| Career                | `core/rpg/career.ts`                                                                | Phase 5; must sit outside a single league's data to persist across franchises |
| World                 | `core/rpg/world/`                                                                   | Phase 9                                                                       |
| Presentation          | `ui/views/ExecutiveOffice/` and future views                                        | Phase 1 started                                                               |
| Memory store          | `core/rpg/db.ts`                                                                    | Phase 1                                                                       |

## 3. Key decisions

1. **Separate RPG database per league** (`rpg-league{lid}`) instead of new stores in ZenGM's league database.
   Rationale: no change to ZenGM's schema version (upstream adds a new version every few months; colliding versions
   would corrupt saves), independent versioned migrations, and RPG data can't break ZenGM. Cost: league export/import
   and "clone league" don't include RPG data yet (planned, see roadmap). League deletion does delete it.
2. **AI bridge inside the local dev server.** The browser cannot hold API keys safely and can't always reach local model
   servers (CORS). The dev server runs on the player's computer, hosts `/api/rpg/v1/*`, keeps settings and keys in a
   gitignored file, accepts only loopback connections, and requires a custom header so other websites can't use it.
3. **Local-first, provider-neutral.** Default is free local Ollama (qwen3:8b). Every provider sits behind one adapter
   interface; no gameplay code depends on provider features. Paid providers need explicit authorization and are never
   a fallback. (Changed 2026-12-16 at Josh's request: originally Anthropic-only.)
4. **JSON protocol instead of native tool calling.** Small models call tools unreliably. The game gathers likely facts
   before the call; the model can ask for one validated lookup round. Output is schema-constrained where the provider
   supports it and validated in the worker either way.
5. **Structured replies are proposals.** Dialogue, tone, proposed actions, commitments, memory notes. Nothing changes
   ZenGM state from them. Future negotiations: the engine decides, the model voices the decision.
6. **Budgeted, rebuilt prompts.** Each turn's prompt is rebuilt from the system prompt, a running summary, recent
   messages that fit, then game facts and memories in the final message. Prompt size stays flat over decades of play.
   (This replaced the Phase 1 append-only history, which only mattered for Anthropic reasoning blocks.)
7. **Characters see the user's view of the world**: fuzzed ratings, public news. Hidden personality numbers never go to
   the UI.

## 4. Known limitations

- AI requires running via `node --run dev` (or `node --run preview` after a build). Opening a deployed static build
  has no bridge.
- League export/import and cloning ignore RPG data.
- The AI cannot take actions yet (by design until Phase 3).
- Multi-tab: two tabs on the same league share the RPG database; concurrent sends in two tabs could interleave.
- The Claude desktop app's built-in browser can't start ZenGM's SharedWorker (dynamic import error); Chrome and Edge
  work.
- Speed on real hardware is not measured yet (no model can be downloaded in the build container). Expect roughly
  20-40 tokens/second for qwen3:8b on an 8 GB laptop GPU. Josh's first laptop test (2026-12-16): about 10 seconds per
  reply.
