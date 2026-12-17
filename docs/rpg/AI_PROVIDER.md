# AI Provider

The game plays its characters with a language model. **By default that model runs free on the player's own computer
through [Ollama](https://ollama.com) (qwen3:8b).** Paid online providers are optional and are never used unless the
player selects one and ticks "I authorize paid AI" in AI Settings.

## Zero-cost guarantee

- No mandatory paid API calls, cloud services, subscriptions or API keys for standard local play.
- No automatic fallback to a paid provider. If Ollama is down, the bridge reports it; it never switches providers.
- The bridge refuses to call a paid provider (or a `custom` endpoint outside the local network) unless
  `paidProvidersAuthorized` is true (HTTP 403, code `paid_not_authorized`). The Anthropic adapter does not use
  server-side model fallbacks.
- If the AI is unavailable: nothing is saved for the failed turn, the player's message goes back into the text box, a
  notice explains what to do with a "Check again" button, and the rest of ZenGM keeps working.

## Pipeline

```
Gameplay (Executive Office)  ->  conversation.ts (worker)
   -> context assembly: facts.ts (game facts), memory.ts (character memories), conversation summary, recent messages,
      all fitted to the context budget by ai/context.ts
   -> ai/aiClient.ts  --HTTP, NDJSON stream-->  tools/lib/rpg/bridge.ts (dev server)
   -> provider adapter (tools/lib/rpg/providers/*) -> model
   <- text
   -> ai/protocol.ts parse + validate (+ one lookup round, corrective retries)
   -> game code saves message, memories, usage (RPG database)
```

No gameplay code knows which provider or model is used.

## Providers

| Provider                         | Adapter                         | Cost          | Notes                                                       |
| -------------------------------- | ------------------------------- | ------------- | ----------------------------------------------------------- |
| Ollama (default)                 | `providers/ollama.ts`           | Free          | Native `/api/chat`, JSON schema via `format`, `think` flag. |
| LM Studio                        | `providers/openaiCompatible.ts` | Free          | OpenAI-compatible server, `localhost:1234/v1`.              |
| Custom OpenAI-compatible         | `providers/openaiCompatible.ts` | Free if local | Treated as paid if its address isn't local/private.         |
| OpenAI, Gemini, Groq, OpenRouter | `providers/openaiCompatible.ts` | Paid          | Gemini uses its OpenAI-compatible endpoint.                 |
| Anthropic                        | `providers/anthropic.ts`        | Paid          | Official SDK, prompt caching on the system prompt.          |

Adding a provider means writing one `ProviderAdapter` (`check`, `listModels`, `generate`) in
`tools/lib/rpg/providers/types.ts` terms.

## Structured JSON protocol (no native tool calling)

Small local models call tools unreliably, so every character reply is one JSON object (`ai/protocol.ts`):

- `mode: "lookup"` with up to 3 `lookups` (`roster`, `player`, `standings`, `schedule`, `finances`, `picks`, `news`).
  Game code validates each subject against real teams/players and answers ("No current player matches X. Do not
  invent one."). One lookup round per turn.
- `mode: "reply"` with `dialogue`, `tone`, `proposedActions`, `commitments`, `memoryNotes`.

Ollama enforces the schema with grammar-constrained decoding; OpenAI-compatible servers get `response_format`
(`schema`, `object` or `none`, configurable per provider); every provider also gets a compact example in the prompt.
Parsing tolerates code fences, `<think>` tags and chatter, fills missing optional fields, caps lists, maps unknown
action types to `other`, and rejects empty dialogue. Invalid output gets a corrective retry (default 2). Most of the
facts are gathered by the game **before** the call (`facts.ts` detects teams, players and topics in the message), so
most turns need no lookup at all.

## Negotiation rule (for Phases 3+)

The engine computes valuation, constraints, legality and acceptable ranges and decides accept / negotiable / reject.
The model only voices that position and extracts what the player asked for. This applies to trades, contracts, free
agency, sponsorships, executive compensation, ownership and commercial deals.

## Settings

Stored by the bridge in `.rpg-ai-settings.json` at the repo root (gitignored, file mode 600). Edited on the
**AI Settings** page (`/settings/ai`, also in the Tools menu). API keys are write-only from the browser: the page sees
only `hasApiKey`. `RPG_OLLAMA_URL` overrides the Ollama address; a legacy `ANTHROPIC_API_KEY` in `.env.rpg` is picked
up as the Anthropic key but never switches the provider.

| Preset             | Model     | Context | Max reply | Reasoning    | Fits                                        |
| ------------------ | --------- | ------- | --------- | ------------ | ------------------------------------------- |
| Performance        | qwen3:4b  | 3072    | 400       | off          | ~3 GB VRAM                                  |
| Balanced (default) | qwen3:8b  | 4096    | 600       | complex only | 8 GB VRAM (~5.2 GB weights + ~0.6 GB cache) |
| Quality            | qwen3:14b | 8192    | 1000      | complex only | ~11 GB, or partial CPU offload              |

All presets: 1 request at a time (others queue), streaming on, temperature 0.7, timeout 180 s, keep-alive 10 min.
Reasoning (`think`) is off for everyday dialogue; tasks are `dialogue`, `complex`, `summary`, each optionally assigned
its own provider/model.

## Bridge API (loopback only, requires header `X-RPG-Client: 1`)

| Endpoint                       | Purpose                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /api/rpg/v1/status`       | ready flag, code (`unreachable`, `model_missing`, `no_model`, `paid_not_authorized`), queue, stats |
| `GET/PUT /api/rpg/v1/settings` | read / save settings (`{settings, preset}`)                                                        |
| `GET /api/rpg/v1/models`       | installed models for a provider                                                                    |
| `POST /api/rpg/v1/test`        | server check plus a tiny timed JSON generation                                                     |
| `POST /api/rpg/v1/generate`    | `{task, messages, schema, maxTokens}`, streams NDJSON `queued/started/delta/done/error`            |

## Context efficiency

Prompts are rebuilt each turn from budgeted sections (`ai/context.ts` `planBudget`): response tokens and a 5% margin
come off the top; facts get 40% of the rest, memories 12%, conversation summary 10%, recent history the remainder
(plus whatever other sections didn't use). When raw history passes about a third of the window, older messages are
folded into a running summary in the background. Prompt size therefore stays flat no matter how long a save runs.
Measured with the test harness: the largest prompt in a long session was about 2,400 tokens for a 4,096 window.

The system prompt and history come first and the game facts last, so Ollama can reuse its cache for the unchanged
prefix.

## Confidentiality

One model plays everyone, but each character's memories are stored under that character's id and only that
character's memories are retrieved for its prompts.
