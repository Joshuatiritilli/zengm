# Memory and Continuity

## Implemented (Phase 1)

- Full conversation history stored (`messages` store), including the exact model content needed to continue.
- Every reply includes model-identified `commitments` and `memoryNotes` (validated, stored on the message, shown in the
  UI). They are not yet used for retrieval.

## Planned (Phase 2)

- Separate stores for memories (with significance score, participants, game date, visibility) and commitments (parties,
  date, description, due date, conditions, status, consequences; spec 6.1).
- Commitments confirmed by game code where possible (for example "more minutes" checked against box scores).
- Retrieval: for each conversation, include the character's top relevant memories and open commitments instead of old
  transcripts. Summarize conversations when they close.
- Distinguish objective history (ZenGM events), character knowledge, interpretations, personal memories and
  commitments (spec 6).
