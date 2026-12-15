# Narrative Engine

Status: planned for Phase 4. Nothing implemented yet.

Design:

- Triggers are deterministic checks on ZenGM state run at phase changes and after each game day (hook into
  `core/game/play.ts` and `core/phase`). Examples from spec 8.1: losing streak, minutes drop, expiring contract, luxury
  tax over budget, major injury, broken commitment.
- An event record has trigger, characters, date, urgency, importance, known information, possible consequences,
  expiry, status and related events (spec 8.2).
- The language model only writes the presentation (messages, meetings); consequences are applied by game code.
- Ignored events can expire with consequences. Simulation can pause on events above a configurable importance.
- Background world activity stays deterministic/probabilistic; AI calls are reserved for player-facing moments.
