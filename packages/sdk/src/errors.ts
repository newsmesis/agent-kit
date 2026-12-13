import type { RateLimitInfo } from "./types.js";

export interface NewsmesisErrorInit {
  status?: number;
  code?: string;
  retryAfterSeconds?: number;
  rateLimit?: RateLimitInfo;
  body?: unknown;
  /** The underlying failure, for example the `TypeError` a failed `fetch` rejects with. */
  cause?: unknown;
}

/** Every failure the client raises: HTTP errors, API error codes, MCP tool errors, 429s, timeouts and network errors. */
export class NewsmesisError extends Error {
  /** HTTP status, or 0 when no response was received. */
  readonly status: number;
  /** API error code such as `INVALID_QUERY`, `RATE_LIMITED`, `invalid_token`, or a JSON-RPC code; `TIMEOUT` or `NETWORK_ERROR` without an answer. */
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly rateLimit?: RateLimitInfo;
  readonly body?: unknown;

  constructor(message: string, init: NewsmesisErrorInit = {}) {
    super(message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "NewsmesisError";
    this.status = init.status ?? 0;
    this.code = init.code ?? "ERROR";
    if (init.retryAfterSeconds !== undefined) this.retryAfterSeconds = init.retryAfterSeconds;
    if (init.rateLimit !== undefined) this.rateLimit = init.rateLimit;
    if (init.body !== undefined) this.body = init.body;
  }
}
