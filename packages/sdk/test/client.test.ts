import { describe, expect, it, vi } from "vitest";
import { Newsmesis, NewsmesisError, parseRateLimit, parseRetryAfter, slugFromUrl } from "../src/index.js";

type Call = { url: string; init: RequestInit; headers: Record<string, string> };

function mockFetch(responses: Array<Response | (() => Response)>) {
  const calls: Call[] = [];
  let i = 0;
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {}, headers: { ...((init?.headers as Record<string, string>) ?? {}) } });
    const r = responses[Math.min(i, responses.length - 1)]!;
    i += 1;
    return typeof r === "function" ? r() : r.clone();
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...(init.headers as object) }, ...init });

const article = (n: number) => ({
  "@type": "NewsArticle",
  name: `Story ${n}`,
  headline: `Story ${n}`,
  url: `https://newsmesis.com/en/story/story-${n}`,
  description: `Desc ${n}`,
  datePublished: "2026-11-26T09:29:30.026Z",
  dateModified: "2026-11-26T09:29:30.026Z",
  articleSection: "Chips",
  encoding: { contentUrl: `https://newsmesis.com/en/story/story-${n}.md` },
  grounding: {
    sources: [{ name: "FT", url: "https://ft.com/x" }],
    verification: { confidence: "Developing", claims: { confirmed: 1, unconfirmed: 3, refuted: 0 }, retracted: false },
  },
});

const rpc = (structuredContent: unknown) => json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{}" }], structuredContent } });

describe("search (/ask)", () => {
  it("posts the query, sends API-Version, and maps results", async () => {
    const { fn, calls } = mockFetch([json({ _meta: {}, results: [article(1)], next_cursor: "abc" })]);
    const client = new Newsmesis({ fetch: fn });
    const page = await client.search("nvidia", { desk: "chips", limit: 5, cursor: "c0" });
    expect(calls[0]!.url).toBe("https://newsmesis.com/ask");
    expect(calls[0]!.headers["api-version"]).toBe("1");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ query: { text: "nvidia", desk: "chips", limit: 5, cursor: "c0" } });
    expect(page.nextCursor).toBe("abc");
    expect(page.results[0]).toMatchObject({
      slug: "story-1",
      title: "Story 1",
      markdownUrl: "https://newsmesis.com/en/story/story-1.md",
      section: "Chips",
      confidence: "Developing",
      claimCounts: { confirmed: 1, unconfirmed: 3, refuted: 0 },
      sources: [{ name: "FT", url: "https://ft.com/x" }],
    });
  });

  it("treats a missing next_cursor as the last page", async () => {
    const { fn } = mockFetch([json({ results: [article(1)] })]);
    const page = await new Newsmesis({ fetch: fn }).search("x");
    expect(page.nextCursor).toBeNull();
  });

  it("returns an empty page for NO_RESULTS", async () => {
    const { fn } = mockFetch([json({ error: { code: "NO_RESULTS", message: "none" } })]);
    const page = await new Newsmesis({ fetch: fn }).search("zzqx");
    expect(page.results).toEqual([]);
  });

  it("throws NewsmesisError with status and code on INVALID_QUERY", async () => {
    const { fn } = mockFetch([json({ error: { code: "INVALID_QUERY", message: "query is empty" } }, { status: 400 })]);
    const err = await new Newsmesis({ fetch: fn }).search("").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NewsmesisError);
    expect(err).toMatchObject({ status: 400, code: "INVALID_QUERY", message: "query is empty" });
  });

  it("throws on a failure body with HTTP 200 other than NO_RESULTS", async () => {
    const { fn } = mockFetch([json({ error: { code: "UNSUPPORTED_MODE", message: "nope" } })]);
    await expect(new Newsmesis({ fetch: fn }).search("x")).rejects.toMatchObject({ code: "UNSUPPORTED_MODE" });
  });
});

describe("searchAll", () => {
  it("follows next_cursor until it is null", async () => {
    const { fn, calls } = mockFetch([
      json({ results: [article(1), article(2)], next_cursor: "p2" }),
      json({ results: [article(3)], next_cursor: null }),
    ]);
    const out: string[] = [];
    for await (const r of new Newsmesis({ fetch: fn }).searchAll("nvidia", { limit: 2 })) out.push(r.slug);
    expect(out).toEqual(["story-1", "story-2", "story-3"]);
    expect(JSON.parse(String(calls[1]!.init.body)).query.cursor).toBe("p2");
  });

  it("stops when the server repeats a cursor and honours maxPages", async () => {
    const { fn } = mockFetch([json({ results: [article(1)], next_cursor: "same" })]);
    const loop: string[] = [];
    for await (const r of new Newsmesis({ fetch: fn }).searchAll("x")) loop.push(r.slug);
    expect(loop).toHaveLength(2);

    const { fn: fn2 } = mockFetch([json({ results: [article(1)], next_cursor: "a" }), json({ results: [article(2)], next_cursor: "b" })]);
    const capped: string[] = [];
    for await (const r of new Newsmesis({ fetch: fn2 }).searchAll("x", { maxPages: 1 })) capped.push(r.slug);
    expect(capped).toEqual(["story-1"]);
  });
});

describe("MCP tools", () => {
  const summary = { slug: "s", title: "T", url: "u", claimCounts: { confirmed: 1, unconfirmed: 0, refuted: 0 } };

  it("latest sends a stateless tools/call with the MCP headers", async () => {
    const { fn, calls } = mockFetch([rpc({ desk: "ai", total: 3, results: [summary], nextCursor: "n1" })]);
    const res = await new Newsmesis({ fetch: fn }).latest({ desk: "ai", limit: 1, cursor: "c" });
    expect(res.nextCursor).toBe("n1");
    expect(calls[0]!.url).toBe("https://newsmesis.com/mcp");
    expect(calls[0]!.headers).toMatchObject({
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
    });
    // /mcp does not read API-Version and its CORS preflight refuses it, so a browser could not call it.
    expect(calls[0]!.headers).not.toHaveProperty("api-version");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: "latest_stories", arguments: { desk: "ai", limit: 1, cursor: "c" } },
    });
  });

  it("searchStories calls search_stories", async () => {
    const { fn, calls } = mockFetch([rpc({ query: "q", desk: null, total: 1, matchMode: "all", results: [summary] })]);
    const res = await new Newsmesis({ fetch: fn }).searchStories("q", { limit: 2 });
    expect(res.matchMode).toBe("all");
    expect(JSON.parse(String(calls[0]!.init.body)).params).toEqual({ name: "search_stories", arguments: { query: "q", limit: 2 } });
  });

  it("getStory passes a slug or URL through and returns the claims", async () => {
    const story = { slug: "s", claims: [{ id: "c1", status: "confirmed" }] };
    const { fn, calls } = mockFetch([rpc(story)]);
    const res = await new Newsmesis({ fetch: fn }).getStory("https://newsmesis.com/en/story/s");
    expect(res.claims[0]!.status).toBe("confirmed");
    expect(JSON.parse(String(calls[0]!.init.body)).params.arguments).toEqual({ slug: "https://newsmesis.com/en/story/s" });
  });

  it("maps an isError tool result to NOT_FOUND", async () => {
    const { fn } = mockFetch([
      json({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: 'No published Newsmesis story has the slug "nope".' }] } }),
    ]);
    await expect(new Newsmesis({ fetch: fn }).getStory("nope")).rejects.toMatchObject({ code: "NOT_FOUND", status: 200 });
  });

  it("maps a JSON-RPC error to NewsmesisError with the numeric code", async () => {
    const { fn } = mockFetch([json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Unknown tool: zz" } })]);
    await expect(new Newsmesis({ fetch: fn }).callTool("zz", {})).rejects.toMatchObject({ code: "-32602", message: "Unknown tool: zz" });
  });

  it("parses an SSE-framed response", async () => {
    const sse = new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent: { total: 0, desk: null, results: [] } } })}\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
    const { fn } = mockFetch([sse]);
    expect((await new Newsmesis({ fetch: fn }).latest()).total).toBe(0);
  });

  it("falls back to parsing the text content when structuredContent is absent", async () => {
    const { fn } = mockFetch([json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: '{"total":2,"desk":null,"results":[]}' }] } })]);
    expect((await new Newsmesis({ fetch: fn }).latest()).total).toBe(2);
  });
});

describe("rate limits and retry", () => {
  const limited = (retryAfter: string) =>
    new Response(JSON.stringify({ error: { code: "RATE_LIMITED", message: "slow down" } }), {
      status: 429,
      headers: { "retry-after": retryAfter, "ratelimit-limit": "60", "ratelimit-remaining": "0", "ratelimit-reset": retryAfter, "ratelimit-policy": "60;w=60" },
    });

  it("waits for Retry-After and retries", async () => {
    const sleep = vi.fn(async () => {});
    const { fn } = mockFetch([limited("2"), json({ results: [article(1)] })]);
    const page = await new Newsmesis({ fetch: fn, sleep }).search("x");
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(page.results).toHaveLength(1);
  });

  it("gives up after maxRetries with a RATE_LIMITED error carrying the headers", async () => {
    const sleep = vi.fn(async () => {});
    const { fn, calls } = mockFetch([limited("1")]);
    const err = await new Newsmesis({ fetch: fn, sleep, retry: { maxRetries: 1 } }).search("x").catch((e: unknown) => e);
    expect(calls).toHaveLength(2);
    expect(err).toMatchObject({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: 1 });
    expect((err as NewsmesisError).rateLimit).toMatchObject({ limit: 60, remaining: 0, resetSeconds: 1, windowSeconds: 60 });
  });

  it("does not wait when Retry-After exceeds maxWaitMs", async () => {
    const sleep = vi.fn(async () => {});
    const { fn, calls } = mockFetch([limited("120")]);
    await expect(new Newsmesis({ fetch: fn, sleep }).search("x")).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 120 });
    expect(calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retry.maxRetries 0 disables retrying", async () => {
    const { fn, calls } = mockFetch([limited("1")]);
    await expect(new Newsmesis({ fetch: fn, retry: { maxRetries: 0 } }).search("x")).rejects.toMatchObject({ status: 429 });
    expect(calls).toHaveLength(1);
  });

  it("exposes RateLimit headers of successful responses", async () => {
    const ok = json({ results: [article(1)] }, { headers: { "ratelimit-limit": "60", "ratelimit-remaining": "59", "ratelimit-reset": "58", "ratelimit-policy": "60;w=60" } });
    const { fn } = mockFetch([ok]);
    const client = new Newsmesis({ fetch: fn });
    const page = await client.search("x");
    expect(page.rateLimit).toEqual({ limit: 60, remaining: 59, resetSeconds: 58, policy: "60;w=60", windowSeconds: 60 });
    expect(client.lastRateLimit?.remaining).toBe(59);
  });

  it("parseRateLimit returns undefined without headers; parseRetryAfter reads dates", () => {
    expect(parseRateLimit(new Headers())).toBeUndefined();
    expect(parseRetryAfter("7")).toBe(7);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6);
    expect(parseRetryAfter("garbage")).toBeUndefined();
  });
});

describe("access tokens", () => {
  it("sends Authorization: Bearer when a token is set, including a token callback", async () => {
    const { fn, calls } = mockFetch([json({ results: [article(1)] })]);
    await new Newsmesis({ fetch: fn, accessToken: "tok" }).search("x");
    expect(calls[0]!.headers.authorization).toBe("Bearer tok");
    const { fn: fn2, calls: calls2 } = mockFetch([json({ results: [article(1)] })]);
    await new Newsmesis({ fetch: fn2, accessToken: async () => "dyn" }).search("x");
    expect(calls2[0]!.headers.authorization).toBe("Bearer dyn");
  });

  it("sends no Authorization header without a token", async () => {
    const { fn, calls } = mockFetch([json({ results: [] })]);
    await new Newsmesis({ fetch: fn }).search("x");
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it("reports a 401 invalid_token from WWW-Authenticate", async () => {
    const res = new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="https://newsmesis.com/.well-known/oauth-protected-resource", error="invalid_token"' } });
    const { fn } = mockFetch([res]);
    await expect(new Newsmesis({ fetch: fn, accessToken: "old" }).search("x")).rejects.toMatchObject({ status: 401, code: "invalid_token" });
  });

  it("fetchAccessToken posts client_credentials with Basic auth and parses the response", async () => {
    const { fn, calls } = mockFetch([json({ access_token: "jwt", token_type: "Bearer", expires_in: 3600, scope: "news:read" })]);
    const before = Date.now();
    const t = await Newsmesis.fetchAccessToken({ clientId: "id", clientSecret: "sec", fetch: fn });
    expect(calls[0]!.url).toBe("https://newsmesis.com/oauth/token");
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from("id:sec").toString("base64")}`);
    expect(String(calls[0]!.init.body)).toBe("grant_type=client_credentials&scope=news%3Aread");
    expect(t).toMatchObject({ accessToken: "jwt", tokenType: "Bearer", expiresIn: 3600, scope: "news:read" });
    expect(t.expiresAt).toBeGreaterThanOrEqual(before + 3_600_000);
  });

  it("fetchAccessToken can send credentials in the body and surfaces OAuth errors", async () => {
    const { fn, calls } = mockFetch([json({ error: "invalid_client", error_description: "bad secret" }, { status: 401 })]);
    const err = await Newsmesis.fetchAccessToken({ clientId: "id", clientSecret: "sec", fetch: fn, clientAuthentication: "post" }).catch((e: unknown) => e);
    expect(String(calls[0]!.init.body)).toContain("client_secret=sec");
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(err).toMatchObject({ status: 401, code: "invalid_client", message: "bad secret" });
  });
});

describe("timeouts, cancellation and dropped connections", () => {
  /** Never answers on its own; rejects the way fetch does when its signal aborts. */
  const hanging = () =>
    vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true })),
    ) as unknown as typeof fetch;

  /** Headers arrive, then the body fails. */
  const brokenBody = (cause: unknown) =>
    (async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"results":['));
            c.error(cause);
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as unknown as typeof fetch;

  it("gives up after timeoutMs with code TIMEOUT", async () => {
    await expect(new Newsmesis({ fetch: hanging(), timeoutMs: 20 }).search("x")).rejects.toMatchObject({
      name: "NewsmesisError",
      code: "TIMEOUT",
      status: 0,
    });
  });

  it("the timeout also covers a body that stalls after the headers", async () => {
    const stalled = (async (_url: unknown, init?: RequestInit) =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("{"));
            init?.signal?.addEventListener("abort", () => c.error(init.signal!.reason), { once: true });
          },
        }),
      )) as unknown as typeof fetch;
    await expect(new Newsmesis({ fetch: stalled, timeoutMs: 20 }).latest()).rejects.toMatchObject({ code: "TIMEOUT", status: 0 });
  });

  it("wraps a connection dropped while the body is read, and keeps the cause", async () => {
    const cause = new TypeError("terminated");
    const err = await new Newsmesis({ fetch: brokenBody(cause) }).search("x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NewsmesisError);
    expect(err).toMatchObject({ code: "NETWORK_ERROR", status: 0, cause });
  });

  it("rejects with the caller's reason, whatever it is, and not as a network error", async () => {
    const custom = new Error("user pressed stop");
    const controller = new AbortController();
    const pending = new Newsmesis({ fetch: hanging() }).search("x", { signal: controller.signal });
    controller.abort(custom);
    await expect(pending).rejects.toBe(custom);

    const timeout = new Newsmesis({ fetch: hanging() }).getStory("s", { signal: AbortSignal.timeout(10) });
    await expect(timeout).rejects.toMatchObject({ name: "TimeoutError" });

    const fn = hanging();
    await expect(new Newsmesis({ fetch: fn }).latest({ signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("aborting during the Retry-After wait stops at once", async () => {
    const { fn, calls } = mockFetch([new Response("{}", { status: 429, headers: { "retry-after": "5" } })]);
    const controller = new AbortController();
    const started = Date.now();
    const pending = new Newsmesis({ fetch: fn }).search("x", { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(calls).toHaveLength(1);
  });

  it("fetchAccessToken reports network failures and timeouts as NewsmesisError", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const credentials = { clientId: "id", clientSecret: "sec" };
    await expect(Newsmesis.fetchAccessToken({ ...credentials, fetch: down })).rejects.toMatchObject({ name: "NewsmesisError", code: "NETWORK_ERROR" });
    await expect(Newsmesis.fetchAccessToken({ ...credentials, fetch: hanging(), timeoutMs: 20 })).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("calls a custom fetch without a receiver, as browsers require of window.fetch", async () => {
    let receiver: unknown = "not called";
    const picky = function (this: unknown) {
      receiver = this;
      return Promise.resolve(json({ results: [] }));
    } as unknown as typeof fetch;
    await new Newsmesis({ fetch: picky }).search("x");
    expect(receiver).toBeUndefined();
  });
});

describe("misc", () => {
  it("honours baseUrl and wraps network failures", async () => {
    const fn = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const err = await new Newsmesis({ fetch: fn, baseUrl: "http://localhost:3000/" }).search("x").catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "NETWORK_ERROR", status: 0 });
    expect(String((fn as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0])).toBe("http://localhost:3000/ask");
  });

  it("slugFromUrl handles URLs, .md twins and bare slugs", () => {
    expect(slugFromUrl("https://newsmesis.com/en/story/abc-def")).toBe("abc-def");
    expect(slugFromUrl("https://newsmesis.com/en/story/abc-def.md")).toBe("abc-def");
    expect(slugFromUrl("https://newsmesis.com/en/story/abc-def/claim/c1")).toBe("abc-def");
    expect(slugFromUrl("abc-def")).toBe("abc-def");
    expect(slugFromUrl("https://newsmesis.com/en/story/100%-growth")).toBe("100%-growth");
  });
});
