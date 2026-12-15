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

## 2. What the RPG adds (Phase 1)

```
Browser (UI thread)                  Browser (game worker)                      Local dev server (Node)
-------------------                  ---------------------                      -----------------------
Executive Office screen   toWorker   api/rpg.ts                                 tools/lib/rpgBridge.ts
 - briefing dashboard   ---------->   core/rpg/conversation.ts   fetch /api/rpg  - reads key from .env.rpg
 - Assistant GM chat                   - builds prompt             ----------->  - calls the AI provider
                                       - tool loop                <-----------   - returns model output
                                     core/rpg/gameStateApi.ts (read-only tools over ZenGM state)
                                     core/rpg/structuredReply.ts (validates model output)
                                     core/rpg/characters.ts (persistent characters)
                                     core/rpg/db.ts (IndexedDB "rpg-league{lid}")
```

### Engine map (spec section 3) and where each will live

| Engine                | Location                                                                            | Status                                                                        |
| --------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Basketball Simulation | ZenGM `core/GameSim.basketball`, `core/game`                                        | Reused as is                                                                  |
| League Management     | ZenGM `core/trade`, `contractNegotiation`, `draft`, `freeAgents`, `season`, `phase` | Reused; RPG wraps it with validated actions (Phase 3+)                        |
| Character             | `core/rpg/characters.ts`                                                            | Phase 1: Assistant GM only                                                    |
| Memory                | `core/rpg/` (planned `memory.ts`)                                                   | Phase 1 stores full history and model-identified notes; retrieval in Phase 2  |
| Narrative             | `core/rpg/` (planned `events/`)                                                     | Phase 4                                                                       |
| Decision              | `core/rpg/structuredReply.ts`, planned `actions.ts`                                 | Phase 1 validates structured replies; consequential actions from Phase 3      |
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
2. **AI bridge inside the local dev server.** The browser cannot hold an API key safely. The dev server already runs
   on the player's computer, so it hosts `/api/rpg/v1/*`, reads the key from `.env.rpg`, accepts only loopback
   connections, and requires a custom header so other websites can't use it.
3. **Agent loop in the worker, not the bridge.** Tools need ZenGM state, which only the worker has. The bridge stays a
   thin, provider-specific pass-through.
4. **Canonical message format** mirrors the Anthropic Messages API content-block format (`RpgApiMessage` in
   `src/common/rpgTypes.ts`). Unknown blocks (like reasoning blocks) are kept opaque and sent back unchanged. Other
   providers would translate in the bridge.
5. **Structured final replies** (dialogue, tone, proposed actions, commitments, memory notes) are requested with a JSON
   schema and validated again in the worker. They are proposals; Phase 1 never changes game state from them.
6. **Append-only conversation history.** Required for the model's reasoning blocks to stay valid across turns and keeps
   the prompt cache effective. The game-date context is added to each player message, not the system prompt.
7. **Characters see the user's view of the world**: fuzzed ratings, public news. Hidden personality numbers never go to
   the UI.

## 4. Known limitations (Phase 1)

- AI requires running via `node --run dev` (or `node --run preview` after a build). Opening a deployed static build
  has no bridge.
- League export/import and cloning ignore RPG data.
- Very long single conversations send their whole history; start a new conversation from the dropdown. Summaries and
  memory retrieval come in Phase 2.
- Only the Anthropic provider is implemented. The interface (`RpgProvider` in `rpgBridge.ts`) is ready for others.
- Multi-tab: two tabs on the same league share the RPG database; concurrent sends in two tabs could interleave.
- The AI cannot take actions yet (by design for Phase 1).
