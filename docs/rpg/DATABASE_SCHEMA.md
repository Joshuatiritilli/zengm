# RPG Database Schema

RPG data is stored in a separate IndexedDB database per league, `rpg-league{lid}`, defined in
`src/worker/core/rpg/db.ts`. ZenGM's own `league{lid}` database is unchanged. The database is deleted with the league.

## Version 1

| Store           | Key           | Indexes          | Contents                                                                                                                                                                           |
| --------------- | ------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meta`          | string        |                  | Reserved for settings and schema notes                                                                                                                                             |
| `characters`    | `id` (string) | `role`           | `RpgCharacter`: name, title, team, hidden personality, voice, background, creation date                                                                                            |
| `conversations` | `id` (auto)   | `characterId`    | `RpgConversation`: channel, title, created/updated game date and time                                                                                                              |
| `messages`      | `id` (auto)   | `conversationId` | `RpgMessage`: role, kind (`chat`; `toolExchange` only in old Phase 1 saves, skipped), text, structured reply, lookups, `meta` (provider, model, time, tokens, attempts), game date |
| `memories`      | `id` (auto)   | `characterId`    | `RpgMemory` (v2): note or commitment, who made it, due, status (open/kept/broken/none), significance, game date, source message                                                    |
| `usage`         | `id` (auto)   |                  | Tokens per AI request                                                                                                                                                              |

Types are in `src/common/rpgTypes.ts`.

## Migrations

`migrations[i]` upgrades version `i` to `i + 1`. To change the schema: bump `RPG_DATABASE_VERSION`, append a migration,
never edit old ones. Planned stores for Phase 2: `relationships`, `memories`, `commitments`, `events`.

## Not yet covered

- League export, import and clone don't include RPG data.
- The cross-league career record (Phase 5) will need its own database because it outlives any one league.
  | `relationships` | `id` (`from|to`) | `fromId`, `toId` | `RpgRelationship` (v3): trust, respect, rapport (-100..100), last 30 changes with reasons |

Version 4 (2026-12-17): added `negotiations` (key `id`, index `characterId`; `RpgNegotiation`: the offer, the
engine's evaluation, any counter, status proposed/countered/executed). Chat messages can carry a `trade` attachment
(the trade card shown under a GM's reply).

Version 3 (2026-12-16): added `relationships`. Commitment memories gained `check` (how the game verifies it, with
baseline), `due` (season and phase), `resolvedAt` and `resolution`. Characters gained `motivations`, `knowledge` and
`pid` (old Assistant GM records are upgraded on read).

Version 2 (2026-12-16): added `memories`. Conversations gained optional `summary` and `summarizedThroughMessageId`.
Usage records gained `task`, `provider`, `ms` and `estimated`.
