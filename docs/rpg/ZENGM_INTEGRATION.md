# ZenGM Integration: Reusable Systems and Integration Points

Audit of spec section 2.1 against the ZenGM source at baseline `4c674d3`. "Reuse" means the RPG calls the existing code;
"Extend" means the RPG wraps or adds to it.

| System                            | ZenGM location                                                                                                  | Plan                 | Notes and limitations                                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Game simulation                   | `worker/core/GameSim.basketball/`, `core/game/`                                                                 | Reuse                | Possession-level sim driven by composite ratings. Tactics (spec 12) need changes here; see COACHING_ENGINE.md.                       |
| Ratings, attributes               | `core/player/genRatings.basketball.ts`, `ovr.basketball.ts`, `common/constants.basketball.ts` (`RATINGS`)       | Reuse                | 15 ratings (hgt, stre, spd, jmp, endu, ins, dnk, ft, fg, tp, oiq, diq, drb, pss, reb).                                               |
| Development, aging                | `core/player/develop.ts`, `developSeason.basketball.ts`                                                         | Reuse                | Coaching budget level affects progression. Future development staff can hook in here.                                                |
| Injuries, fatigue                 | `core/player/injury.ts`, GameSim                                                                                | Reuse                | Health budget affects recovery.                                                                                                      |
| Statistics and history            | `core/player/stats*`, `db` stores `players`, `teamStats`, `games`                                               | Reuse                |                                                                                                                                      |
| Scheduling, standings, playoffs   | `core/season/`, `util/orderTeams.ts`                                                                            | Reuse                | No calendar dates; time = season/phase/day.                                                                                          |
| Draft and lottery                 | `core/draft/`                                                                                                   | Reuse                |                                                                                                                                      |
| Contracts, cap, luxury tax        | `common/contracts.ts`, `core/contract/`, `core/finances/`                                                       | Reuse                | Contracts are now multi-season `Contract` objects (`p.contracts`). Formatted amounts are millions; raw amounts thousands.            |
| Contract negotiation              | `core/contractNegotiation/`                                                                                     | Extend (Phase 5)     | Player decision uses mood (`moodInfo`). Agents and conversation wrap this; final terms must go through `accept`.                     |
| Trades                            | `core/trade/` (`processTrade`, `makeItWork`, `summary`, `betweenAiTeams`), `core/team/ValueChangeCalculator.ts` | Extend (Phase 3)     | Legality via `trade.summary` warnings; AI acceptance via team value change ("dv"). Conversational trades must end in `processTrade`. |
| AI roster management, free agency | `core/freeAgents/`, `core/team/`                                                                                | Reuse                | Background AI activity already exists.                                                                                               |
| Expansion, relocation             | `core/team/expandVote.ts`, `relocateVote.ts`, `expansionDraft/`                                                 | Reuse                |                                                                                                                                      |
| Team finances                     | `core/finances/`, team season `revenues`/`expenses`/`budget`                                                    | Extend (Phases 6-8)  | Avoid double-counting: sponsor and merch revenue already exist. See FINANCIAL_MODEL.md.                                              |
| Owner                             | `core/season/updateOwnerMood.ts`, `phase/genMessage.ts`                                                         | Extend (Phase 5)     | Owner mood (wins, playoffs, money) and firing already exist; the RPG's ownership character should read and later influence this.     |
| Player mood                       | `core/player/moodComponents.ts`, `moodInfo.ts`, `genMoodTraits.ts`                                              | Extend (Phases 2, 4) | Components: market size, facilities, team performance, hype, loyalty, trades, playing time, rookie contract, etc. Basis for morale.  |
| Messages/news                     | `db` stores `messages`, `events`; `util/logEvent.ts`                                                            | Reuse                | Owner messages and league news. Narrative engine can emit events through `logEvent`.                                                 |
| Save games                        | `worker/db/`, `core/league/` (create, export, import, clone, remove)                                            | Extend               | RPG uses a separate DB per league; export/import integration is future work.                                                         |
| Play menu / time                  | `worker/api/playMenu.ts`, `core/game/play.ts`                                                                   | Extend (Phase 4)     | Interrupting simulation for important events will hook into `play.ts` / `updatePlayMenu`.                                            |

## Integration points used so far

| Point                      | File                                                                                                           | What the RPG does                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Dev server request handler | `tools/lib/server.ts`                                                                                          | Mounts the AI bridge on `/api/rpg/*`. |
| Worker API registry        | `src/worker/api/index.ts`                                                                                      | Adds the `rpg` category.              |
| League deletion            | `src/worker/core/league/remove.ts`                                                                             | Deletes `rpg-league{lid}`.            |
| Routes, views, menu        | `src/ui/util/routeInfos.ts`, `src/ui/views/index.ts`, `src/worker/views/index.ts`, `src/ui/util/menuItems.tsx` | Adds the Executive Office page.       |

## Integration points planned

- `core/phase/newPhase*` and `core/game/play.ts`: daily briefings, event triggers, commitment evaluation, interrupting
  simulation.
- `core/trade/processTrade.ts`: execute AI-negotiated trades after validation and explicit player approval.
- `core/contractNegotiation/accept.ts`: execute negotiated contracts.
- `core/finances` and team season rows: add commercial revenue lines in a way that doesn't double count.
- `core/league/exportLeague` / import / clone: include RPG data.
