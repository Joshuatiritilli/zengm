# Game-State API

Implemented in `src/worker/core/rpg/gameStateApi.ts`. Read-only queries over ZenGM state. Results are compact JSON
with money as `$X.XM` strings. Ratings are fuzzed like the normal UI.

How the model reaches them (since 2026-12-16, provider-neutral): the model does not call these directly.
`facts.ts` runs them **before** each model call for the teams, players and topics the player's message mentions and
renders compact text lines within the token budget ("GAME FACTS"). If the model needs more, it replies with
`mode: "lookup"` and up to 3 lookups (`roster`, `player`, `standings`, `schedule`, `finances`, `picks`, `news`, each
with a subject). Game code validates every subject against real teams and players and answers once per turn; unknown
names get "No current player matches X. Do not invent one."

| Tool                  | Input                             | Returns                                                                                                                                                                               |
| --------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_league_overview` | none                              | Date, user team, record and conference rank, payroll, cap, cap space, tax line and bill, min payroll, min/max contract, cap type, games per season, max roster, trade deadline status |
| `get_team_roster`     | `team?`                           | Players sorted by ovr: pid, name, age, pos, ovr, pot, skills, contract, injury, per-game stats                                                                                        |
| `get_standings`       | none                              | Standings per conference: rank, team, abbrev, record, streak                                                                                                                          |
| `find_players`        | `name`                            | Up to 15 matches with team or status (free agent, draft prospect)                                                                                                                     |
| `get_player`          | `pid`                             | Profile, contract, injury, birth, college, draft, awards, career by season                                                                                                            |
| `get_schedule`        | `team?, numUpcoming?, numRecent?` | Upcoming opponents and recent results                                                                                                                                                 |
| `get_team_finances`   | `team?`                           | Revenue and expense breakdown, profit, cash, attendance, ticket price, hype, population, payroll, owner mood (own team only)                                                          |
| `get_free_agents`     | `limit?`                          | Best free agents with asking contract and whether the user can afford them under ZenGM cap rules, plus cap space                                                                      |
| `get_draft_picks`     | `team?`                           | Owned picks with origin                                                                                                                                                               |
| `get_league_news`     | `limit?`                          | Recent events this season                                                                                                                                                             |

`team` accepts an abbreviation, city, name or "city name"; omitted means the user's team. Bad input returns
`{ error }` with `is_error: true`, so the model can correct itself.

The Executive Office dashboard reuses the same functions (`src/worker/views/executiveOffice.ts`), so the dashboard and
the Assistant GM always agree.

## Planned (consequential actions, Phase 3+)

Actions will be proposals that pass through validation before anything changes: `evaluate_trade`, `propose_trade`,
`submit_contract_offer`, `record_commitment`, `schedule_meeting`, etc. Every consequential action needs explicit player
approval or a standing delegation rule (spec 26.2), and must go through ZenGM's own functions (`processTrade`,
`contractNegotiation.accept`).
