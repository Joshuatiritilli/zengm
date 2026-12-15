# Character System

## Implemented (Phase 1)

`src/worker/core/rpg/characters.ts`. One character, the Assistant GM, created the first time the Executive Office is
opened in a league. Name from ZenGM's name generator. Thirteen hidden traits (0-100, from spec 5.2) drawn from normal
distributions, turned into a plain-language "voice" for the prompt. Numbers never reach the UI.

## Planned (Phase 2)

- Character types from spec 5.1, created on demand. Players link to ZenGM `pid` and reuse ZenGM's mood traits
  (F = fame, L = loyalty, $ = money, W = winning) as a starting point for motivations.
- Motivations as a small list of weighted goals that change over time.
- Directional relationships (trust, respect, rapport, resentment...) stored per pair, changed only by bounded amounts
  from validated events, never set freely by the model.
- Knowledge boundaries: which conversations and events a character knows.
