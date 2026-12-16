# Development Roadmap (refined after Phase 0)

The phase list follows spec section 31. This version adds what we learned from the code audit.

## Phase 0: Repository and architecture. DONE

Fork builds and runs unmodified (Node 24, pnpm 12). License reviewed. Architecture, persistence and integration points
documented (ARCHITECTURE.md, ZENGM_INTEGRATION.md). Baseline: upstream commit `4c674d3`.

## Phase 1: AI integration and Executive Office. DONE (first version)

Done:

- Local AI bridge in the dev server, loopback-only (now multi-provider, Ollama by default).
- RPG database per league with versioned migrations.
- Read-only game-state API: 9 tools (overview, roster, standings, find players, player profile, schedule, finances,
  draft picks, league news).
- Persistent Assistant GM character with hidden personality traits.
- Conversation engine with a tool loop, structured validated replies, rollback on failure, usage tracking.
- Executive Office page: briefing dashboard + chat with conversation history.
- Verified in the real game with a stand-in AI server.
- 2026-12-16: switched to free local AI by default (Ollama qwen3:8b), multi-provider bridge, AI Settings page, JSON
  protocol, memory retrieval and summaries, streaming/cancel/regenerate. See AI_PROVIDER.md.

Remaining polish (small, do alongside Phase 2):

- Run with real qwen3:8b on Josh's laptop; tune prompt, budgets and presets from real speed and quality.
- Include RPG data in league export/import/clone.
- Show estimated cost (not just tokens) in the usage line.

## Phase 2: Characters, relationships and memory

1. Generalize `characters.ts` into a character registry: Assistant GM, head coach (from ZenGM has no coach person, so
   create one), owner, other teams' GMs, and on-demand characters for players and agents (linked by `pid`).
2. Directional relationships store (`relationships`, keyed `[fromId, toId]`), bounded numeric changes only.
3. Memory: persist `memoryNotes` and `commitments` from structured replies into `memories` and `commitments` stores;
   significance scoring; retrieval of relevant memories into the prompt; summaries for long conversations.
4. Knowledge boundaries: which conversations and events each character knows about.
5. Talk to anyone from a contact directory.

## Phase 3: Conversational trade negotiations

Wrap `core/trade`: tools `evaluate_trade`, `propose_trade` that build a trade object, run `trade.summary` for legality
and `ValueChangeCalculator` for the other team's valuation, then let the opposing GM character negotiate within bounds
derived from that valuation plus relationship modifiers (capped). Execution only after explicit player approval, via
`processTrade`. Record negotiations and outcomes.

## Phase 4: Narrative events and player management

Event triggers evaluated at phase changes and after game days (losing streaks, minutes drops, expiring contracts,
luxury tax, injuries, broken promises). Daily briefing. Player meetings using ZenGM's mood components. Event expiry and
consequences. Simulation interruption settings.

## Phase 5: Contracts, free agency and ownership

Agent characters. Conversational negotiation that ends in `contractNegotiation.accept`. Ownership character tied to
ZenGM `ownerMood`, with objectives and approval workflows. Career record that persists across leagues (needs storage in
the `meta` database or a separate `rpg-career` database).

## Phases 6 to 11

As in the spec: global brand and commercial foundation (6), commercial negotiations (7), corporate management and
investments (8), media and world activity (9), advanced coaching and tactical simulation (10), refinement and long-term
testing (11). Notes from the audit:

- Phase 6 must reconcile with ZenGM's existing `sponsor` and `merch` revenue to avoid double counting.
- Phase 10 changes GameSim, which risks statistical balance; it needs large automated sim runs for calibration.
- Phase 9 background activity should stay deterministic or probabilistic; reserve AI calls for player-facing events.

## Open questions for Josh (gameplay-level)

None blocking right now. Phase 2 will introduce a head coach character; ZenGM has no coach person today, so we'll invent
one with a personality that matches the team's coaching budget level.
