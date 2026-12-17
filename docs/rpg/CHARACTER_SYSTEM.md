# Character System

`src/worker/core/rpg/characters.ts` (registry), `relationships.ts`, `commitments.ts`.

## Characters (Phase 2)

Created on demand the first time the player contacts them, then persistent:

| Id             | Role          | Knowledge | Notes                                                               |
| -------------- | ------------- | --------- | ------------------------------------------------------------------- |
| `assistant-gm` | `assistantGm` | internal  | Phase 1 character                                                   |
| `head-coach`   | `headCoach`   | internal  | ZenGM has no coach person, so the RPG creates one                   |
| `owner`        | `owner`       | internal  | Always gets the team's finances and ZenGM's owner mood in its facts |
| `gm-{tid}`     | `rivalGm`     | external  | One per other team; motivations follow ZenGM's team strategy        |
| `player-{pid}` | `player`      | player    | Linked to the ZenGM player; team kept in sync with ZenGM            |

Each has 13 hidden traits (0-100, spec 5.2), adjusted by role (players use ZenGM mood traits: F, L, $, W), a
plain-language voice derived from them, a background and 2-3 motivations (spec 5.3). Numbers never reach the UI.

## Knowledge boundaries

`facts.ts` filters what each character sees (CLAUDE.md rule 7):

- internal (staff, owner): everything, including the owner-mood line.
- external (other GMs): their own team is "home" for rosters, schedule, finances and picks; the user's team only
  through public information (no owner mood).
- player: his own player card always, public team information; no team finances (lookups for finances are refused).

Memories are stored per character, so no character sees another's private conversations.

## Relationships

`relationships` store (DB v3), one directional record per pair (`{fromId}|{toId}`; the human GM is `gm`). Trust,
respect and rapport from -100 to 100, with a history of the last 30 changes. Changes come only from fixed events:

| Event                  | Change                            |
| ---------------------- | --------------------------------- |
| Character feels warmer | rapport +2 (max 4 per game day)   |
| Character feels cooler | rapport -2 (max 4 per game day)   |
| Promise kept           | trust +10, respect +3, rapport +3 |
| Promise broken         | trust -15, respect -5, rapport -5 |

The model reports only `feeling` (warmer/same/cooler); the game applies the capped change. The prompt and UI get plain
words ("trusts you", "cool"), never numbers.

## Communication channels

Meet in person, phone call or text message, chosen when starting a conversation. The channel changes reply style.

## Planned

- Agents, scouts, CFO, journalists, sponsors (later phases).
- Relationships between characters (not only toward the GM), motivations that change over time.
- Characters starting conversations themselves (Phase 4 narrative events).
