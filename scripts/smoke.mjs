// Live, read-only smoke test against https://newsmesis.com (or NEWSMESIS_BASE_URL).
// Not part of `npm test`. Run `npm run build` first.
import assert from "node:assert/strict";
import { Newsmesis } from "../packages/sdk/dist/index.js";
import { TOOLS } from "../packages/mcp/dist/tools.js";

const baseUrl = process.env.NEWSMESIS_BASE_URL ?? "https://newsmesis.com";
const client = new Newsmesis({ baseUrl });
let failed = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : e}`);
  }
}

await step("latest", async () => {
  const res = await client.latest({ limit: 3 });
  assert.ok(res.results.length > 0 && res.results.length <= 3);
  assert.ok(res.results[0].url.startsWith("https://"));
  globalThis.__slug = res.results[0].slug;
});
await step("searchStories", async () => {
  const res = await client.searchStories("nvidia", { limit: 2 });
  assert.ok(["all", "partial", "none"].includes(res.matchMode));
});
await step("search (/ask)", async () => {
  const page = await client.search("nvidia", { limit: 2 });
  assert.ok(page.results.length > 0);
  assert.ok(page.results[0].slug);
  console.log(`     next cursor: ${page.nextCursor ?? "none (pagination not deployed or last page)"}`);
  console.log(`     rate limit:  ${JSON.stringify(page.rateLimit ?? "no RateLimit headers")}`);
});
await step("getStory", async () => {
  const story = await client.getStory(globalThis.__slug);
  assert.ok(Array.isArray(story.claims));
  assert.ok(story.url.startsWith("https://"));
});
await step("getStory unknown slug -> NOT_FOUND", async () => {
  await assert.rejects(client.getStory("no-such-story-zzzz"), { code: "NOT_FOUND" });
});
await step("local tool list matches live tools/list", async () => {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const live = (await res.json()).result.tools;
  assert.deepEqual(live.map((t) => t.name), TOOLS.map((t) => t.name));
  for (const t of TOOLS) {
    const l = live.find((x) => x.name === t.name);
    assert.deepEqual(l.annotations, t.annotations, `${t.name} annotations`);
    assert.equal(l.description, t.description, `${t.name} description`);
    assert.deepEqual(l.inputSchema, t.inputSchema, `${t.name} inputSchema`);
    assert.deepEqual(l.outputSchema, t.outputSchema, `${t.name} outputSchema`);
  }
});

if (failed) {
  console.log(`${failed} step(s) failed`);
  process.exit(1);
}
console.log("smoke passed");
