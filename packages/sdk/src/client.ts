import { NewsmesisError } from "./errors.js";
import { parseRateLimit, parseRetryAfter } from "./ratelimit.js";
import type {
  AccessToken,
  AskResult,
  Confidence,
  LatestResult,
  ListOptions,
  NewsmesisOptions,
  RateLimitInfo,
  SearchPage,
  SearchStoriesResult,
  Story,
  TokenResponse,
} from "./types.js";

export const DEFAULT_BASE_URL = "https://newsmesis.com";
/**
 * Major version of the public agent API this client targets. Sent as the `API-Version` header on `/ask`,
 * the path that reads it. `/mcp` is versioned by `MCP-Protocol-Version`, and its CORS preflight does not
 * allow `API-Version`: sending it there makes every MCP call fail in a browser.
 */
export const API_VERSION = "1";
const MCP_PROTOCOL_VERSION = "2025-11-25";
const DEFAULT_TIMEOUT_MS = 30_000;

type Json = Record<string, unknown>;

function isRecord(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** Resolves after `ms`, or rejects with the signal's reason as soon as it aborts. */
function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Last path segment of a story URL, or the input if it is already a slug. */
export function slugFromUrl(urlOrSlug: string): string {
  const m = /\/story\/([^/?#]+?)(?:\.md)?(?:[/?#]|$)/.exec(urlOrSlug);
  if (!m?.[1]) return urlOrSlug;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1]; // a stray "%" is not an escape
  }
}

interface HttpReply {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
}

/**
 * One HTTP exchange, body included, under one timeout. Rejects with the caller's abort reason when
 * `signal` aborted, and with a `NewsmesisError` (`TIMEOUT` or `NETWORK_ERROR`, status 0) otherwise.
 * The body is read here because a connection can also drop, stall or be cancelled after the headers.
 */
async function exchange(doFetch: typeof fetch, url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal | null): Promise<HttpReply> {
  if (signal?.aborted) throw signal.reason;
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await doFetch(url, { ...init, signal: controller.signal });
    return { status: res.status, ok: res.ok, headers: res.headers, text: await res.text() };
  } catch (cause) {
    if (signal?.aborted) throw signal.reason;
    if (timedOut) throw new NewsmesisError(`No complete answer from ${url} within ${timeoutMs} ms`, { code: "TIMEOUT", cause });
    throw new NewsmesisError(`Network error calling ${url}: ${cause instanceof Error ? cause.message : String(cause)}`, { code: "NETWORK_ERROR", cause });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function toAskResult(item: unknown): AskResult | null {
  if (!isRecord(item)) return null;
  const url = str(item.url);
  const title = str(item.headline) ?? str(item.name);
  if (!url || !title) return null;
  const grounding = isRecord(item.grounding) ? item.grounding : {};
  const verification = isRecord(grounding.verification) ? grounding.verification : {};
  const claims = isRecord(verification.claims) ? verification.claims : null;
  const encoding = isRecord(item.encoding) ? item.encoding : {};
  const sources = Array.isArray(grounding.sources) ? grounding.sources : [];
  const confidence = str(verification.confidence);
  return {
    slug: slugFromUrl(url),
    title,
    description: str(item.description) ?? "",
    url,
    markdownUrl: str(encoding.contentUrl),
    publishedAt: str(item.datePublished),
    modifiedAt: str(item.dateModified),
    section: str(item.articleSection),
    confidence: confidence as Confidence | null,
    claimCounts: claims
      ? {
          confirmed: Number(claims.confirmed ?? 0),
          unconfirmed: Number(claims.unconfirmed ?? 0),
          refuted: Number(claims.refuted ?? 0),
        }
      : null,
    retracted: verification.retracted === true,
    sources: sources.flatMap((s) =>
      isRecord(s) && typeof s.url === "string" ? [{ name: str(s.name) ?? "", url: s.url }] : [],
    ),
    raw: item,
  };
}

/**
 * Client for the public Newsmesis agent API: NLWeb `/ask` search and the read-only MCP tools.
 * Zero dependencies; uses the global `fetch`.
 */
export class Newsmesis {
  readonly baseUrl: string;
  /** Rate-limit headers from the most recent response that carried them. */
  lastRateLimit: RateLimitInfo | undefined;

  private readonly accessToken: AccessToken | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly maxWaitMs: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private rpcId = 0;

  constructor(options: NewsmesisOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.accessToken = options.accessToken;
    this.fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.maxRetries = options.retry?.maxRetries ?? 2;
    this.maxWaitMs = options.retry?.maxWaitMs ?? 10_000;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.sleep = options.sleep ?? defaultSleep;
  }

  /**
   * Exchange client credentials for an access token (POST /oauth/token, `client_credentials`, scope
   * `news:read`). Tokens are optional: they only move you to the higher rate-limit tier.
   */
  static async fetchAccessToken(options: {
    clientId: string;
    clientSecret: string;
    baseUrl?: string;
    scope?: string;
    fetch?: typeof fetch;
    /** `basic` (default) sends HTTP Basic; `post` sends the credentials in the form body. */
    clientAuthentication?: "basic" | "post";
    /** Longest wait for the complete answer, in milliseconds. Default 30000. 0 disables it. */
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<TokenResponse> {
    const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
    const form = new URLSearchParams({ grant_type: "client_credentials", scope: options.scope ?? "news:read" });
    const headers: Record<string, string> = {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    };
    if (options.clientAuthentication === "post") {
      form.set("client_id", options.clientId);
      form.set("client_secret", options.clientSecret);
    } else {
      // encodeURIComponent output is ASCII, so btoa is safe; unlike Buffer it exists in every runtime with fetch.
      headers.authorization = `Basic ${btoa(`${encodeURIComponent(options.clientId)}:${encodeURIComponent(options.clientSecret)}`)}`;
    }
    const res = await exchange(
      doFetch,
      `${base}/oauth/token`,
      { method: "POST", headers, body: form.toString() },
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      options.signal,
    );
    const body = parseBody(res.text, res.headers.get("content-type"));
    if (!res.ok || !isRecord(body) || typeof body.access_token !== "string") {
      const err = isRecord(body) ? body : {};
      throw new NewsmesisError(
        str(err.error_description) ?? str(err.error) ?? `Token request failed with HTTP ${res.status}`,
        { status: res.status, code: str(err.error) ?? "token_error", body },
      );
    }
    const expiresIn = Number(body.expires_in ?? 3600);
    return {
      accessToken: body.access_token,
      tokenType: str(body.token_type) ?? "Bearer",
      expiresIn,
      scope: str(body.scope) ?? "news:read",
      expiresAt: Date.now() + expiresIn * 1000,
    };
  }

  /**
   * Search the published, verified stories through NLWeb `/ask`. One page per call; pass
   * `nextCursor` back as `cursor` for the next page, or use `searchAll`.
   */
  async search(query: string, options: ListOptions = {}): Promise<SearchPage> {
    const q: Json = { text: query };
    if (options.desk) q.desk = options.desk;
    if (options.limit !== undefined) q.limit = options.limit;
    if (options.cursor) q.cursor = options.cursor;
    const { body, rateLimit } = await this.send("/ask", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "api-version": API_VERSION },
      body: JSON.stringify({ query: q }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!isRecord(body)) throw new NewsmesisError("Unexpected /ask response", { status: 200, body });
    if (isRecord(body.error)) {
      const code = str(body.error.code) ?? "ERROR";
      if (code === "NO_RESULTS") return { results: [], nextCursor: null, rateLimit };
      throw new NewsmesisError(str(body.error.message) ?? code, { status: 200, code, body, ...(rateLimit ? { rateLimit } : {}) });
    }
    const items = Array.isArray(body.results) ? body.results : [];
    const results = items.flatMap((it) => {
      const r = toAskResult(it);
      return r ? [r] : [];
    });
    const next = body.next_cursor;
    return { results, nextCursor: typeof next === "string" && next.length > 0 ? next : null, rateLimit };
  }

  /** Iterate every matching story, following `next_cursor` until the last page. */
  async *searchAll(query: string, options: Omit<ListOptions, "cursor"> & { maxPages?: number } = {}): AsyncGenerator<AskResult> {
    const { maxPages, ...rest } = options;
    let cursor: string | undefined;
    let pages = 0;
    const seen = new Set<string>();
    for (;;) {
      const page = await this.search(query, { ...rest, ...(cursor ? { cursor } : {}) });
      pages += 1;
      for (const r of page.results) yield r;
      if (!page.nextCursor || page.results.length === 0) return;
      if (seen.has(page.nextCursor)) return;
      seen.add(page.nextCursor);
      if (maxPages !== undefined && pages >= maxPages) return;
      cursor = page.nextCursor;
    }
  }

  /** Keyword search through the MCP tool `search_stories`: story summaries plus `total` and `matchMode`. */
  async searchStories(query: string, options: ListOptions = {}): Promise<SearchStoriesResult> {
    const args: Json = { query };
    if (options.desk) args.desk = options.desk;
    if (options.limit !== undefined) args.limit = options.limit;
    if (options.cursor) args.cursor = options.cursor;
    return this.callTool<SearchStoriesResult>("search_stories", args, options.signal);
  }

  /** Newest stories first, optionally on one desk (MCP tool `latest_stories`). */
  async latest(options: ListOptions = {}): Promise<LatestResult> {
    const args: Json = {};
    if (options.desk) args.desk = options.desk;
    if (options.limit !== undefined) args.limit = options.limit;
    if (options.cursor) args.cursor = options.cursor;
    return this.callTool<LatestResult>("latest_stories", args, options.signal);
  }

  /** Full story with sources and every claim's verdict. Accepts a slug or a newsmesis.com story URL. */
  async getStory(slugOrUrl: string, options: { signal?: AbortSignal } = {}): Promise<Story> {
    return this.callTool<Story>("get_story", { slug: slugOrUrl }, options.signal);
  }

  /** Call any tool on the public MCP endpoint and return its `structuredContent`. */
  async callTool<T>(name: string, args: Json, signal?: AbortSignal): Promise<T> {
    this.rpcId += 1;
    const { body, rateLimit } = await this.send("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MCP_PROTOCOL_VERSION,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: this.rpcId, method: "tools/call", params: { name, arguments: args } }),
      ...(signal ? { signal } : {}),
    });
    const rl = rateLimit ? { rateLimit } : {};
    if (!isRecord(body)) throw new NewsmesisError("Unexpected /mcp response", { status: 200, body, ...rl });
    if (isRecord(body.error)) {
      throw new NewsmesisError(str(body.error.message) ?? "MCP error", {
        status: 200,
        code: String(body.error.code ?? "MCP_ERROR"),
        body,
        ...rl,
      });
    }
    const result = body.result;
    if (!isRecord(result)) throw new NewsmesisError("MCP response has no result", { status: 200, body, ...rl });
    if (result.isError === true) {
      const content = Array.isArray(result.content) ? result.content : [];
      const first = content.find((c): c is Json => isRecord(c) && typeof c.text === "string");
      const text = first ? String(first.text) : "Tool call failed";
      const code = /no published newsmesis story/i.test(text) ? "NOT_FOUND" : "TOOL_ERROR";
      throw new NewsmesisError(text, { status: 200, code, body, ...rl });
    }
    if (isRecord(result.structuredContent)) return result.structuredContent as T;
    const content = Array.isArray(result.content) ? result.content : [];
    const first = content.find((c): c is Json => isRecord(c) && typeof c.text === "string");
    if (first) {
      try {
        const parsed: unknown = JSON.parse(String(first.text));
        if (isRecord(parsed)) return parsed as T;
      } catch {
        /* fall through */
      }
    }
    throw new NewsmesisError("Tool result has no structuredContent", { status: 200, body, ...rl });
  }

  private async authHeader(): Promise<Record<string, string>> {
    if (!this.accessToken) return {};
    const token = typeof this.accessToken === "function" ? await this.accessToken() : this.accessToken;
    return token ? { authorization: `Bearer ${token}` } : {};
  }

  private async send(path: string, init: RequestInit): Promise<{ body: unknown; rateLimit: RateLimitInfo | undefined }> {
    const url = `${this.baseUrl}${path}`;
    const { signal, ...rest } = init;
    for (let attempt = 0; ; attempt += 1) {
      const headers = { ...(init.headers as Record<string, string>), ...(await this.authHeader()) };
      const res = await exchange(this.fetchImpl, url, { ...rest, headers }, this.timeoutMs, signal);
      const rateLimit = parseRateLimit(res.headers);
      if (rateLimit) this.lastRateLimit = rateLimit;
      const body = parseBody(res.text, res.headers.get("content-type"));
      if (res.ok) return { body, rateLimit };

      const rl = rateLimit ? { rateLimit } : {};
      if (res.status === 429) {
        const retryAfter = parseRetryAfter(res.headers.get("retry-after")) ?? rateLimit?.resetSeconds;
        const waitMs = (retryAfter ?? 1) * 1000;
        if (attempt < this.maxRetries && waitMs <= this.maxWaitMs) {
          await (signal ? this.sleep(waitMs, signal) : this.sleep(waitMs));
          continue;
        }
        throw new NewsmesisError("Rate limited by Newsmesis" + (retryAfter !== undefined ? `; retry after ${retryAfter}s` : ""), {
          status: 429,
          code: "RATE_LIMITED",
          body,
          ...(retryAfter !== undefined ? { retryAfterSeconds: retryAfter } : {}),
          ...rl,
        });
      }
      throw errorFromResponse(res, body, rl);
    }
  }
}

function parseBody(text: string, contentType: string | null): unknown {
  if (text.length === 0) return undefined;
  if (contentType?.includes("text/event-stream")) {
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        try {
          return JSON.parse(line.slice(5).trim());
        } catch {
          /* keep scanning */
        }
      }
    }
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorFromResponse(res: HttpReply, body: unknown, rl: { rateLimit?: RateLimitInfo }): NewsmesisError {
  let code = `HTTP_${res.status}`;
  let message = `Newsmesis returned HTTP ${res.status}`;
  if (isRecord(body)) {
    if (isRecord(body.error)) {
      code = str(body.error.code) ?? code;
      message = str(body.error.message) ?? message;
    } else if (typeof body.error === "string") {
      code = body.error;
      message = str(body.error_description) ?? body.error;
    }
  }
  if (res.status === 401) {
    const www = res.headers.get("www-authenticate") ?? "";
    const m = /error="([^"]+)"/.exec(www);
    if (m?.[1]) code = m[1];
    if (code.startsWith("HTTP_")) code = "invalid_token";
    message = isRecord(body) ? message : "Access token rejected; remove it to read anonymously, or fetch a fresh one";
  }
  return new NewsmesisError(message, { status: res.status, code, body, ...rl });
}
