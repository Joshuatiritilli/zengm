# Franchise RPG Change Log

ZenGM's own change log is the root `CHANGELOG.md`. This file covers RPG work only.

## 2026-12-17: Trade screen deals in trade talks

- The office reads the deal on ZenGM's Trade screen (`getTradeScreenOffer`): a banner points to that team's GM, the
  trade card loads the deal ("Load from Trade screen"), and the GM's prompt gets the draft with the game's view
  (salary rules, the team's verdict, the game's counter) as "TRADE SCREEN DRAFT".
- A trade made from the office clears the matching Trade screen deal, like ZenGM's own Propose.

## 2026-12-17: Phase 3, trade negotiations with other GMs

- Trade card in the office when talking to another team's GM: tick your players and picks and theirs (naming players
  in the chat fills it in), add a note, propose.
- The engine decides (`rpg/trades.ts`): ZenGM's salary rules (`trade.summary`), the other team's valuation
  (`ValueChangeCalculator`, same thresholds as ZenGM's trade screen), counteroffers (`makeItWork`, up to 2 more
  assets). Relationship nudge capped at 0.75. Offers are validated (ownership, untradable players, deadline).
- The GM voices the decision (`rpg/tradeTalk.ts`, "THE GAME'S DECISION" in the prompt); `tradeWordsMismatch` sends
  back a reply that agrees to a rejected deal or refuses an accepted one.
- Trades execute only on "Make this trade" / "Accept their counter", re-evaluated at that moment, through ZenGM's
  `processTrade`. Completed trades build the relationship; lowball offers cost a little respect.
- RPG database v4 (`negotiations`). New unit tests and `tools/rpg-test/e2e-trades.cjs`.

## 2026-12-17: Sensible "who should we release" advice (from Josh's chat)

- The head coach suggested releasing Dyson Daniels (ovr 58, a starter) to sign a 45-rated free agent.
- The team situation facts now list the weakest players by value (rating, plus upside for players 24 and under) as
  release candidates, name the 8-man core that should never be released, and explain that a release opens one roster
  spot but frees no cap space.
- Then it suggested releasing Keshon Gilbert and Zuby Ejiofor (41/55) over RayJ Dennis, Jalen Wilson, Asa Newell and
  Henri Veesaar. Value is now mostly current rating, with only a small bonus for upside at 24 and under
  (`playerValue`), and the 4 weakest are listed weakest first.
- New check (`findBadReleases` in `grounding.ts`): a reply that says to drop, release or cut anyone outside the 4
  weakest gets one corrective retry naming them instead. "Drop", "release" and "cut" now pull roster
  facts.

## 2026-12-17: Only real free agents get recommended (from Josh's free agency chat)

- The head coach offered Dejounte Murray, Josh Hart and Jalen Brunson as free agents; all three were on other teams.
  Real-player names make small models assume famous players are available.
- New check (`findNotFreeAgents` in `grounding.ts`): when the talk is about free agency or signing, a reply that offers
  a player on another team gets one corrective retry naming his team and listing free agents the team can actually
  sign. Own players and trade talk are left alone.
- Free agent facts now list the ones the team can afford first, so an over-the-cap team sees minimum-contract options
  instead of stars it can't sign.
- Checked on qwen3:8b: after the correction the coach recommends only signable free agents.
- Free agents the team can't pay (asking more than the cap rules allow) are corrected the same way, and every
  free agency correction lists the free agents the team can sign now.

## 2026-12-17: Characters give real advice instead of stalling

- "Let me check their stats" in a reply is caught (`isDeferral` in `grounding.ts`): the game runs the lookup itself
  (players named, free agents, roster) and asks the character to answer with the results, once per reply.
- Facts are picked from the last few messages too, so a follow-up like "go ahead" keeps the free agent data.
- Prompt rules: give specific recommendations with names and numbers; never promise to check later.
- Free agent lines add skills and this season's stats; the team situation adds depth by position.
- Skill tags are written out in words ("three-point shooter", "rebounder") in player and free agent facts, so
  characters describe players from the data instead of guessing.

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
