/** Desk slugs the public corpus is organised into. */
export const DESKS = ["ai", "platforms", "chips", "startups", "security", "policy"] as const;
export type Desk = (typeof DESKS)[number];

export type Confidence = "High" | "Medium" | "Developing";
export type ClaimStatus = "confirmed" | "unconfirmed" | "refuted";

export interface ClaimCounts {
  confirmed: number;
  unconfirmed: number;
  refuted: number;
}

export interface DeskRef {
  slug: Desk;
  label: string;
  url: string;
}

/** A story summary as returned by the MCP tools `search_stories` and `latest_stories`. */
export interface StorySummary {
  slug: string;
  title: string;
  /** One-paragraph standfirst. */
  description: string;
  /** Canonical story URL to cite. */
  url: string;
  markdownUrl: string;
  publishedAt: string;
  modifiedAt: string;
  desk: DeskRef | null;
  desks: Desk[];
  confidence: Confidence;
  claimCounts: ClaimCounts;
  retracted: boolean;
}

export interface Source {
  outlet: string;
  url: string;
  kind: "official" | "report" | "rumor" | "interpretation";
  title?: string;
}

export interface Claim {
  id: string;
  text: string;
  status: ClaimStatus;
  statusLabel: string;
  /** Review page for this claim. */
  url: string;
  sourceUrls: string[];
}

/** One entry of a story's update log. */
export interface StoryUpdate {
  /** ISO 8601. */
  at: string;
  note: string;
}

/** A full story as returned by the MCP tool `get_story`. */
export interface Story extends StorySummary {
  kicker?: string;
  author?: string;
  sourceReportedAt?: string;
  whatHappened: string;
  whatWeKnow: string[];
  whatWeDontKnow: string[];
  whyItMatters: string;
  factCheck?: { claim: string; verdict: string; verdictLabel: string };
  sources: Source[];
  claims: Claim[];
  updates: StoryUpdate[];
  corrections: number;
}

/** Result of `searchStories` (MCP `search_stories`). */
export interface SearchStoriesResult {
  query: string;
  desk: Desk | null;
  total: number;
  matchMode: "all" | "partial" | "none";
  results: StorySummary[];
  /** Absent or null on the last page. */
  nextCursor?: string | null;
}

/** Result of `latest` (MCP `latest_stories`). */
export interface LatestResult {
  desk: Desk | null;
  total: number;
  results: StorySummary[];
  nextCursor?: string | null;
}

/** One hit from the NLWeb `/ask` endpoint, flattened from the schema.org NewsArticle. */
export interface AskResult {
  slug: string;
  title: string;
  description: string;
  url: string;
  markdownUrl: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  /** Desk label, for example "Chips". */
  section: string | null;
  confidence: Confidence | null;
  claimCounts: ClaimCounts | null;
  retracted: boolean;
  sources: { name: string; url: string }[];
  /** The unmodified schema.org object from the response. */
  raw: Record<string, unknown>;
}

export interface SearchPage {
  results: AskResult[];
  /** Pass to `search({ cursor })` for the next page. Null on the last page, or when the server sends no cursor. */
  nextCursor: string | null;
  rateLimit: RateLimitInfo | undefined;
}

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  /** Seconds until the window resets. */
  resetSeconds?: number;
  /** Raw `RateLimit-Policy` header, for example `60;w=60`. */
  policy?: string;
  /** Window length in seconds parsed from the policy, if present. */
  windowSeconds?: number;
}

export interface ListOptions {
  desk?: Desk;
  /** 1 to 20. Server default is 10. */
  limit?: number;
  /** Opaque cursor from a previous page. It only fits the same query and desk. */
  cursor?: string;
  /** Cancels the call, including a wait for `Retry-After`. The call rejects with `signal.reason`. */
  signal?: AbortSignal;
}

export interface RetryOptions {
  /** Extra attempts after a 429. Default 2. Use 0 to disable. */
  maxRetries?: number;
  /** Longest Retry-After the client will wait for, in milliseconds. Default 10000. A longer wait throws instead. */
  maxWaitMs?: number;
}

export type AccessToken = string | (() => string | Promise<string>);

export interface NewsmesisOptions {
  /** Default `https://newsmesis.com`. */
  baseUrl?: string;
  /** Optional Newsmesis access token. It only raises the rate limit; reads work without it. */
  accessToken?: AccessToken;
  /** Custom fetch, for tests or proxies. Default: global `fetch`. */
  fetch?: typeof fetch;
  retry?: RetryOptions;
  /** Longest wait for one complete answer, in milliseconds. Default 30000. 0 disables it. */
  timeoutMs?: number;
  /** Replaceable sleep, for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface TokenResponse {
  accessToken: string;
  tokenType: string;
  /** Lifetime in seconds. */
  expiresIn: number;
  scope: string;
  /** Epoch milliseconds at which the token expires. */
  expiresAt: number;
}
