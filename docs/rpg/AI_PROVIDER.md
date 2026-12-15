# AI Provider and Runtime Integration

## How it works

The game is a browser app, so it can't keep an API key secret. The key lives only on the player's computer, in
`.env.rpg` (gitignored), and is read only by the local AI bridge `tools/lib/rpgBridge.ts`, which runs inside the dev
server (`node --run dev`, or `node --run preview`).

Endpoints (served on the same origin as the game):

| Endpoint                 | Purpose                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /api/rpg/v1/status` | Is a provider configured, which model and effort level. Never returns the key.                    |
| `POST /api/rpg/v1/chat`  | `{ system: string[], messages, tools, outputSchema? }` -> `{ content, stopReason, model, usage }` |

Safety:

- Only loopback connections are accepted, even if the server is started with `--host`.
- Requests must carry the `X-RPG-Client: 1` header. Browsers won't send a custom header cross-origin without a CORS
  preflight, which the server never approves, so other websites can't spend the key.
- Config is re-read on each request, so editing `.env.rpg` needs no restart.

## Configuration (`.env.rpg`, see `.env.rpg.example`)

| Setting              | Default           | Meaning                                                                 |
| -------------------- | ----------------- | ----------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`  | (none)            | Required for AI conversations. Environment variable overrides the file. |
| `RPG_MODEL`          | `claude-opus-5-5` | Any Messages API model id.                                              |
| `RPG_EFFORT`         | `medium`          | `low`, `medium`, `high`, `xhigh`, `max`. Lower is cheaper and faster.   |
| `RPG_MAX_TOKENS`     | `16000`           | Max output tokens per request.                                          |
| `ANTHROPIC_BASE_URL` | (none)            | Used for testing against a stand-in server.                             |

## Request details (Anthropic provider)

- Adaptive thinking, `output_config.effort` from config, JSON-schema structured output for the final reply.
- Server-side refusal fallbacks are on (`server-side-fallback-2026-07-01`, `fallbacks: "default"`): if the model
  declines a request, the API retries it on a fallback model in the same call. Remove in `rpgBridge.ts` if unwanted.
- The first system block (character and rules) is cached with `cache_control`. History is append-only so the cache
  stays valid across turns.
- Non-streaming requests (the game waits for the complete reply).

## Provider abstraction

`RpgProvider` in `rpgBridge.ts` has one method, `chat(request)`. The request/response format mirrors the Anthropic
Messages API content blocks (`RpgApiMessage` in `src/common/rpgTypes.ts`). Adding OpenAI or a local model means writing
another `RpgProvider` that translates to and from that format. Not implemented yet.

## Cost management

- Each tool round is one request; a typical question uses 2 requests. Usage is stored per request in the RPG database
  and shown under the chat.
- Planned: cost estimate display, per-session budgets, cheaper model for classification tasks (event detection,
  commitment evaluation), memory summaries so long careers don't resend whole histories.
