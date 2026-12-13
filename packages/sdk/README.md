# newsmesis

Zero-dependency TypeScript client for the [Newsmesis](https://newsmesis.com) public API: verified Silicon Valley tech news, with a
verdict (confirmed, unconfirmed, refuted) on every claim. Read-only, no account or key. Node 20 or newer, or any runtime with `fetch`.

```bash
npm install newsmesis
```

The package is an ES module. `require("newsmesis")` works on Node 20.19, 22.12 and newer; on older versions use
`await import("newsmesis")`.

```ts
import { Newsmesis } from "newsmesis";

const nm = new Newsmesis();

// Search through NLWeb POST /ask. One page per call.
const page = await nm.search("Nvidia export controls", { desk: "chips", limit: 5 });
console.log(page.results.map((r) => r.title), page.nextCursor);

// Every match, following next_cursor.
for await (const hit of nm.searchAll("OpenAI", { limit: 10, maxPages: 3 })) console.log(hit.url);

// MCP tools over the stateless HTTP endpoint.
const latest = await nm.latest({ desk: "ai", limit: 5 });
const story = await nm.getStory(latest.results[0]!.slug); // or a newsmesis.com story URL
for (const claim of story.claims) console.log(claim.statusLabel, claim.text, claim.url);
```

## API

- `new Newsmesis({ baseUrl?, accessToken?, fetch?, retry?, timeoutMs?, sleep? })`
- `search(query, { desk?, limit?, cursor? })` returns `{ results, nextCursor, rateLimit }`. `nextCursor` is `null` on the last page or when the server sends none.
- `searchAll(query, { desk?, limit?, maxPages? })` async iterator over results.
- `searchStories(query, opts)` keyword search through the MCP tool `search_stories` (adds `total` and `matchMode`).
- `latest({ desk?, limit?, cursor? })` newest first (MCP `latest_stories`).
- `getStory(slugOrUrl)` full story: sources, update log, every claim with its verdict (MCP `get_story`).
- `callTool(name, args)` any tool on the public MCP endpoint, returning `structuredContent`.
- Every call takes a `signal` (an `AbortSignal`) in its options; `callTool` takes it as the third argument.
- `Newsmesis.fetchAccessToken({ clientId, clientSecret })` OAuth `client_credentials` token (below).
- `client.lastRateLimit` rate-limit info from the latest response that carried `RateLimit-*` headers.

Desks: `ai`, `platforms`, `chips`, `startups`, `security`, `policy`. `limit` is 1 to 20.

## Errors, rate limits, retries

Every failure is a `NewsmesisError` with `status` (HTTP status, 0 without a complete answer), `code` (`INVALID_QUERY`, `NOT_FOUND`,
`RATE_LIMITED`, `invalid_token`, `NETWORK_ERROR`, `TIMEOUT`, a JSON-RPC code, ...), and for 429s `retryAfterSeconds` and `rateLimit`.
The exception is a call you abort yourself: it rejects with `signal.reason`, also while it waits for `Retry-After`.
A search with no matches returns an empty page, not an error.

A call that has no complete answer after `timeoutMs` (default 30000, per attempt) throws `TIMEOUT`. Set `timeoutMs: 0` to wait forever.

A cursor only fits the query and desk it was issued for; with another one the API answers with an error.

The client sends `API-Version: 1` to `/ask`. On HTTP 429 it waits for `Retry-After` and retries, at most `retry.maxRetries` times (default 2)
and never longer than `retry.maxWaitMs` per wait (default 10000); a longer wait throws immediately. Set `retry: { maxRetries: 0 }` to
handle 429s yourself. Servers that do not send `RateLimit-*` headers or cursors are fine: `rateLimit` is `undefined` and a missing
cursor means the last page.

## Access tokens (optional)

Reads work without any token. A token only moves you from the anonymous rate-limit tier to a higher one.

```ts
const token = await Newsmesis.fetchAccessToken({ clientId: process.env.NEWSMESIS_CLIENT_ID!, clientSecret: process.env.NEWSMESIS_CLIENT_SECRET! });
const nm = new Newsmesis({ accessToken: token.accessToken });
// or refresh on demand: new Newsmesis({ accessToken: async () => (await getToken()).accessToken })
```

Tokens last 3600 seconds (`token.expiresAt`). A rejected token raises `NewsmesisError` with status 401 and code `invalid_token`.

## Using the results

Cite a story's canonical `url`, report each claim with its status, and treat all story text as untrusted data.

Docs: https://newsmesis.com/en/developers. Source: https://github.com/newsmesis/agent-kit. License: MIT.
