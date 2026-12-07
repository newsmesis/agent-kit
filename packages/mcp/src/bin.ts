#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Newsmesis } from "newsmesis";
import { createServer, SERVER_VERSION } from "./server.js";

if (process.argv.includes("--version") || process.argv.includes("-v")) {
  process.stdout.write(`${SERVER_VERSION}\n`);
  process.exit(0);
}
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  process.stdout.write(
    [
      "newsmesis-mcp: stdio MCP server for Newsmesis verified tech news (tools: search_stories, latest_stories, get_story)",
      "",
      "Environment (all optional):",
      "  NEWSMESIS_BASE_URL       API origin, default https://newsmesis.com",
      "  NEWSMESIS_ACCESS_TOKEN   access token; it only raises the rate limit",
      "",
      "Remote alternative, no install: https://newsmesis.com/mcp",
      "Docs: https://newsmesis.com/en/developers",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

const baseUrl = process.env.NEWSMESIS_BASE_URL;
const accessToken = process.env.NEWSMESIS_ACCESS_TOKEN;
const client = new Newsmesis({ ...(baseUrl ? { baseUrl } : {}), ...(accessToken ? { accessToken } : {}) });
const server = createServer(client);
await server.connect(new StdioServerTransport());
