# Memory and Continuity

## Implemented

- Full conversation history stored (`messages` store). Old Phase 1 tool-exchange records are kept but skipped.
- `memories` store (`src/worker/core/rpg/memory.ts`): each character's notes and commitments, saved from the validated
  `memoryNotes` and `commitments` of every reply. Near-duplicates (keyword similarity >= 0.75) are skipped. Commitments
  have significance 3 and status `open`; notes have significance 1. Regenerating or rolling back a reply deletes the
  memories it created.
- Retrieval: for each message, open commitments first, then notes ranked by keyword overlap with the message,
  significance and recency, within the memory token budget. This works across conversations.
- Conversation summaries: when unsummarized history passes about a third of the context window, older messages are
  folded into `conversation.summary` in the background (task `summary`); the last 4 messages stay verbatim.
- Confidentiality: memories are keyed by character id; a character's prompt only ever includes its own memories.

## Planned (Phase 2+)

- Commitments confirmed or broken by game code where possible (for example "more minutes" checked against box scores),
  and status updates (`kept`, `broken`) with relationship consequences.
- Memory for every character; visibility rules for what a character could plausibly know.
- Distinguish objective history (ZenGM events), character knowledge, interpretations, personal memories and
  commitments (spec 6). Consider embeddings for retrieval if keyword matching proves too weak.
