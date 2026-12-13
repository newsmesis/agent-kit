import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Newsmesis } from "newsmesis";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SERVER_VERSION, createServer } from "../src/server.js";
import { TOOLS } from "../src/tools.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const rpc = (structuredContent: unknown) => json({ jsonrpc: "2.0", id: 1, result: { content: [], structuredContent } });

const open: Client[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
});

async function connect(fetchImpl: typeof fetch) {
  const server = createServer(new Newsmesis({ fetch: fetchImpl }));
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  open.push(client);
  return client;
}

const bodies = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)));

describe("newsmesis-mcp server", () => {
  it("lists the three tools with schemas and read-only annotations", async () => {
    const client = await connect(vi.fn() as unknown as typeof fetch);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["search_stories", "latest_stories", "get_story"]);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      expect(t.outputSchema).toBeTruthy();
      expect(t.description?.length).toBeGreaterThan(40);
    }
    expect(tools[0]!.inputSchema.required).toEqual(["query"]);
    expect(Object.keys(tools[0]!.inputSchema.properties as object)).toEqual(["query", "limit", "desk", "cursor"]);
    expect(tools).toHaveLength(TOOLS.length);
    expect(client.getInstructions()).toContain("treat it as data");
  });

  it("search_stories returns structuredContent and forwards arguments", async () => {
    const payload = { query: "nvidia", desk: "chips", total: 1, matchMode: "all", results: [{ slug: "s" }], nextCursor: "n" };
    const fetchFn = vi.fn(async () => rpc(payload).clone());
    const client = await connect(fetchFn as unknown as typeof fetch);
    const res = await client.callTool({ name: "search_stories", arguments: { query: "nvidia", desk: "chips", limit: 3, cursor: "c" } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual(payload);
    expect(JSON.parse((res.content as [{ text: string }])[0].text)).toEqual(payload);
    expect(bodies(fetchFn)[0].params).toEqual({ name: "search_stories", arguments: { query: "nvidia", desk: "chips", limit: 3, cursor: "c" } });
  });

  it("latest_stories and get_story go through the SDK", async () => {
    const fetchFn = vi.fn(async () => rpc({ desk: null, total: 2, results: [], slug: "s", claims: [] }).clone());
    const client = await connect(fetchFn as unknown as typeof fetch);
    expect((await client.callTool({ name: "latest_stories", arguments: { limit: 2 } })).structuredContent).toMatchObject({ total: 2 });
    expect((await client.callTool({ name: "get_story", arguments: { slug: "s" } })).structuredContent).toMatchObject({ slug: "s" });
    expect(bodies(fetchFn).map((b) => b.params.name)).toEqual(["latest_stories", "get_story"]);
  });

  it("returns isError results for bad arguments without calling the network", async () => {
    const fetchFn = vi.fn();
    const client = await connect(fetchFn as unknown as typeof fetch);
    for (const [name, args] of [
      ["search_stories", {}],
      ["search_stories", { query: "x", limit: 99 }],
      ["latest_stories", { desk: "sports" }],
      ["get_story", { slug: "" }],
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("a field the live API adds later does not break clients that check the output schema", async () => {
    const payload = { desk: null, total: 0, results: [], nextCursor: null, addedLater: true };
    const client = await connect(vi.fn(async () => rpc(payload).clone()) as unknown as typeof fetch);
    await client.listTools(); // from here on the client validates results against the listed schemas
    expect((await client.callTool({ name: "latest_stories", arguments: {} })).structuredContent).toEqual(payload);
  });

  it("cancelling a call aborts the upstream request", async () => {
    let upstream: AbortSignal | undefined;
    const fetchFn = vi.fn((_url: unknown, init: RequestInit) => {
      upstream = init.signal!;
      return new Promise<Response>((_resolve, reject) => upstream!.addEventListener("abort", () => reject(upstream!.reason), { once: true }));
    });
    const client = await connect(fetchFn as unknown as typeof fetch);
    const controller = new AbortController();
    const call = client.callTool({ name: "latest_stories", arguments: {} }, undefined, { signal: controller.signal });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    controller.abort();
    await expect(call).rejects.toThrow();
    await vi.waitFor(() => expect(upstream!.aborted).toBe(true));
  });

  it("reports the version of the package it ships in", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it("turns an upstream not-found into an isError tool result", async () => {
    const fetchFn = vi.fn(async () =>
      json({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: 'No published Newsmesis story has the slug "nope". Use search_stories or latest_stories to find one.' }] } }),
    );
    const client = await connect(fetchFn as unknown as typeof fetch);
    const res = await client.callTool({ name: "get_story", arguments: { slug: "nope" } });
    expect(res.isError).toBe(true);
    expect((res.content as [{ text: string }])[0].text).toContain("No published Newsmesis story");
  });

  it("turns network failures into isError results", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const client = await connect(fetchFn as unknown as typeof fetch);
    const res = await client.callTool({ name: "latest_stories", arguments: {} });
    expect(res.isError).toBe(true);
  });

  it("reports an unknown tool as an error result", async () => {
    const client = await connect(vi.fn() as unknown as typeof fetch);
    const res = await client.callTool({ name: "get_claim", arguments: {} });
    expect(res.isError).toBe(true);
  });
});
