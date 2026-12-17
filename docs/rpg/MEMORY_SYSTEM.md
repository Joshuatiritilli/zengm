# Memory and Continuity

## Implemented

- Full conversation history stored (`messages` store). Old Phase 1 tool-exchange records are kept but skipped.
- `memories` store (`src/worker/core/rpg/memory.ts`): each character's notes and commitments, saved from the validated
  `memoryNotes` and `commitments` of every reply. Near-duplicates (keyword similarity >= 0.75) are skipped. Commitments
  have significance 3 and status `open`; notes have significance 1. Regenerating or rolling back a reply deletes the
  memories it created.
- Grounding (`grounding.ts`): a player commitment is kept only if a promise sentence in the player's message supports
  it (not a question, has first-person promise language, not "I'll think about it"); clear player promises the model
  missed are added from the player's own words, with a due date parsed where present ("before the draft"). Character
  commitments must be supported by what the character said.
- Retrieval: for each message, open commitments first, then notes ranked by keyword overlap with the message,
  significance and recency, within the memory token budget. This works across conversations.
- Conversation summaries: when unsummarized history passes about a third of the context window, older messages are
  folded into `conversation.summary` in the background (task `summary`); the last 4 messages stay verbatim.
- Confidentiality: memories are keyed by character id; a character's prompt only ever includes its own memories.

## Promise follow-through (Phase 2, `commitments.ts`)

When the GM makes a promise, the game classifies it and captures a baseline:

| Kind      | Example                                 | Kept when                                                         |
| --------- | --------------------------------------- | ----------------------------------------------------------------- |
| budget    | "more scouting budget before the draft" | that budget level is above the baseline                           |
| minutes   | "you'll get more minutes" (to a player) | after 5+ games, average minutes up by 3 or more                   |
| extension | "we'll extend you this summer"          | the player's contract runs past the old end year                  |
| manual    | "I'll look into a trade"                | never judged automatically; flagged to the character once overdue |

Due dates come from the wording ("before the draft", "by the deadline", "next season"), default end of the regular
season. Trading away the player a promise was about breaks it. Promises are evaluated when the office opens and before
every conversation. A result updates the promise, changes the relationship, and adds a lasting memory ("The GM kept a
promise to you...") so the character can bring it up years later. The office shows a Promises panel with every
promise and its status.

## Planned (Phase 3+)

- More checkable promise types (trades, roles, luxury tax) and promises made by characters to the GM.
- Distinguish objective history (ZenGM events), character knowledge, interpretations, personal memories and
  commitments (spec 6). Consider embeddings for retrieval if keyword matching proves too weak.
