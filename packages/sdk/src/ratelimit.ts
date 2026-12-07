import type { RateLimitInfo } from "./types.js";

function int(value: string | null): number | undefined {
  if (value === null) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

/** Read `RateLimit-*` headers. Returns undefined when the server sent none. */
export function parseRateLimit(headers: Headers): RateLimitInfo | undefined {
  const info: RateLimitInfo = {};
  const limit = int(headers.get("ratelimit-limit"));
  const remaining = int(headers.get("ratelimit-remaining"));
  const reset = int(headers.get("ratelimit-reset"));
  const policy = headers.get("ratelimit-policy");
  if (limit !== undefined) info.limit = limit;
  if (remaining !== undefined) info.remaining = remaining;
  if (reset !== undefined) info.resetSeconds = reset;
  if (policy) {
    info.policy = policy;
    const w = /;\s*w=(\d+)/.exec(policy);
    if (w?.[1]) info.windowSeconds = Number.parseInt(w[1], 10);
  }
  return Object.keys(info).length > 0 ? info : undefined;
}

/** Retry-After as seconds. Accepts delta-seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return secs;
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, Math.ceil((at - now) / 1000));
  return undefined;
}
