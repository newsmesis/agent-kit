import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { run } from "../src/main.js";

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

const article = {
  headline: "Nvidia halts shipments",
  name: "Nvidia halts shipments",
  url: "https://newsmesis.com/en/story/nvidia-halts",
  description: "Nvidia told partners to stop.",
  datePublished: "2026-11-26T09:29:30.026Z",
  articleSection: "Chips",
  grounding: { sources: [], verification: { confidence: "Developing", claims: { confirmed: 1, unconfirmed: 3, refuted: 0 }, retracted: false } },
};

const summary = {
  slug: "tsmc",
  title: "TSMC adds $100 billion",
  description: "TSMC committed more.",
  url: "https://newsmesis.com/en/story/tsmc",
  markdownUrl: "https://newsmesis.com/en/story/tsmc.md",
  publishedAt: "2026-12-04T22:39:06.942Z",
  modifiedAt: "2026-12-04T22:39:06.942Z",
  desk: { slug: "chips", label: "Chips", url: "https://newsmesis.com/en/desk/chips" },
  desks: ["chips"],
  confidence: "Medium",
  claimCounts: { confirmed: 4, unconfirmed: 0, refuted: 0 },
  retracted: false,
};

const story = {
  ...summary,
  author: "Newsmesis",
  whatHappened: "TSMC committed another $100 billion.",
  whatWeKnow: ["Fact one"],
  whatWeDontKnow: ["Open question"],
  whyItMatters: "It matters.",
  sources: [{ outlet: "TechCrunch", url: "https://techcrunch.com/x", kind: "report" }],
  claims: [{ id: "c1", text: "TSMC added $100B.", status: "confirmed", statusLabel: "Confirmed", url: "https://newsmesis.com/en/story/tsmc/claim/c1", sourceUrls: ["https://techcrunch.com/x"] }],
  updates: [],
  corrections: 0,
};

const rpc = (structuredContent: unknown) => json({ jsonrpc: "2.0", id: 1, result: { content: [], structuredContent } });

function harness(fetchImpl: typeof fetch, env: Record<string, string> = {}) {
  let out = "";
  let err = "";
  const io = { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s), env, fetch: fetchImpl };
  return { io, out: () => out, err: () => err };
}

const fetchOf = (...rs: Response[]) => {
  let i = 0;
  return vi.fn(async () => rs[Math.min(i++, rs.length - 1)]!.clone()) as unknown as typeof fetch;
};

describe("newsmesis CLI", () => {
  it("--help and --version exit 0", async () => {
    const h = harness(fetchOf());
    expect(await run(["--help"], h.io)).toBe(0);
    expect(h.out()).toContain("newsmesis search <query>");
    const v = harness(fetchOf());
    expect(await run(["--version"], v.io)).toBe(0);
    expect(v.out()).toMatch(/^\d+\.\d+\.\d+\n$/);
  });

  it("prints usage and exits 2 with no command", async () => {
    const h = harness(fetchOf());
    expect(await run([], h.io)).toBe(2);
    expect(h.out()).toContain("Usage:");
  });

  it("rejects unknown flags, bad desks and bad limits with exit 2", async () => {
    for (const argv of [["search", "x", "--nope"], ["latest", "--desk", "sports"], ["latest", "--limit", "99"], ["frobnicate"], ["search"], ["read"]]) {
      const h = harness(fetchOf());
      expect(await run(argv, h.io), argv.join(" ")).toBe(2);
      expect(h.err()).toContain("error:");
    }
  });

  it("search prints readable text and the next-page hint", async () => {
    const fetchFn = fetchOf(json({ results: [article], next_cursor: "CUR1" }));
    const h = harness(fetchFn);
    expect(await run(["search", "nvidia", "shipments", "--desk", "chips", "--limit", "3"], h.io)).toBe(0);
    expect(h.out()).toContain("1. Nvidia halts shipments");
    expect(h.out()).toContain("https://newsmesis.com/en/story/nvidia-halts");
    expect(h.out()).toContain("1 confirmed, 3 unconfirmed, 0 refuted");
    expect(h.out()).toContain('Next page: newsmesis search "nvidia shipments" --desk chips --limit 3 --cursor CUR1');
    const sent = JSON.parse(String((fetchFn as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1].body));
    expect(sent.query).toEqual({ text: "nvidia shipments", desk: "chips", limit: 3 });
  });

  it("the next-page hint survives a shell: expansions stay literal and --base-url is repeated", async () => {
    const h = harness(fetchOf(json({ results: [article], next_cursor: "C" })));
    expect(await run(["search", "what's $NVDA", "--base-url", "http://localhost:3000"], h.io)).toBe(0);
    expect(h.out()).toContain(`Next page: newsmesis search 'what'\\''s $NVDA' --base-url http://localhost:3000 --cursor C\n`);
  });

  it("search --json prints parseable JSON", async () => {
    const h = harness(fetchOf(json({ results: [article] })));
    expect(await run(["search", "nvidia", "--json"], h.io)).toBe(0);
    const parsed = JSON.parse(h.out());
    expect(parsed.nextCursor).toBeNull();
    expect(parsed.results[0].headline).toBe("Nvidia halts shipments");
  });

  it("search says so when nothing matches", async () => {
    const h = harness(fetchOf(json({ error: { code: "NO_RESULTS", message: "none" } })));
    expect(await run(["search", "zzqx"], h.io)).toBe(0);
    expect(h.out()).toContain("No stories found.");
  });

  it("latest lists stories and passes the cursor", async () => {
    const fetchFn = fetchOf(rpc({ desk: "chips", total: 9, results: [summary], nextCursor: "N2" }));
    const h = harness(fetchFn);
    expect(await run(["latest", "--desk", "chips", "--cursor", "N1"], h.io)).toBe(0);
    expect(h.out()).toContain("TSMC adds $100 billion");
    // The server refuses a cursor without the desk it was issued for, so the hint must carry it.
    expect(h.out()).toContain("Next page: newsmesis latest --desk chips --cursor N2");
    const body = JSON.parse(String((fetchFn as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1].body));
    expect(body.params).toEqual({ name: "latest_stories", arguments: { desk: "chips", cursor: "N1" } });
  });

  it("read prints the story with each claim, its verdict and sources", async () => {
    const h = harness(fetchOf(rpc(story)));
    expect(await run(["read", "https://newsmesis.com/en/story/tsmc"], h.io)).toBe(0);
    const out = h.out();
    expect(out).toContain("What happened");
    expect(out).toContain("- Fact one");
    expect(out).toContain("What we do not know");
    expect(out).toContain("- TechCrunch (report): https://techcrunch.com/x");
    expect(out).toContain("- [Confirmed] TSMC added $100B.");
    expect(out).toContain("review: https://newsmesis.com/en/story/tsmc/claim/c1");
    expect(out).toContain("source: https://techcrunch.com/x");
  });

  it("read --json prints the structured story", async () => {
    const h = harness(fetchOf(rpc(story)));
    expect(await run(["read", "tsmc", "--json"], h.io)).toBe(0);
    expect(JSON.parse(h.out()).claims[0].id).toBe("c1");
  });

  it("maps API failures to exit 1 with a readable message", async () => {
    const h = harness(fetchOf(json({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: 'No published Newsmesis story has the slug "nope".' }] } })));
    expect(await run(["read", "nope"], h.io)).toBe(1);
    expect(h.err()).toContain("No published Newsmesis story");
    expect(h.err()).toContain("NOT_FOUND");
  });

  it("the built binary survives a reader that closes the pipe early", async () => {
    const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url)); // `npm test` builds first
    const child = spawn(process.execPath, [bin, "--help"]);
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.stdout.destroy();
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(stderr).toBe("");
    expect(code).toBe(0);
  }, 30_000);

  it("uses NEWSMESIS_ACCESS_TOKEN and NEWSMESIS_BASE_URL from the environment", async () => {
    const fetchFn = fetchOf(json({ results: [article] }));
    const h = harness(fetchFn, { NEWSMESIS_ACCESS_TOKEN: "tok", NEWSMESIS_BASE_URL: "http://localhost:3000" });
    await run(["search", "x"], h.io);
    const [url, init] = (fetchFn as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe("http://localhost:3000/ask");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });
});
