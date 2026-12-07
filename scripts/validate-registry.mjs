// Validates registry/*/server.json: local invariants always, and the official schema through
// `mcp-publisher validate` when that binary is on PATH (it fetches the current schema).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const files = ["registry/news/server.json", "registry/docs/server.json"];
const mcpPkg = JSON.parse(readFileSync("packages/mcp/package.json", "utf8"));
let failed = 0;

for (const file of files) {
  const server = JSON.parse(readFileSync(file, "utf8"));
  try {
    assert.match(server.name, /^com\.newsmesis\/[a-z0-9-]+$/, "name must be in the com.newsmesis namespace");
    assert.ok(server.description.length <= 100, "description is at most 100 characters");
    assert.ok(server.remotes?.length || server.packages?.length, "needs a remote or a package");
    for (const p of server.packages ?? []) {
      assert.equal(p.identifier, mcpPkg.name, "package identifier is the npm package");
      assert.equal(p.version, mcpPkg.version, "package version matches packages/mcp/package.json");
      assert.equal(server.name, mcpPkg.mcpName, "server name matches the npm package mcpName");
    }
    console.log(`ok   ${file} (local checks)`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${file}: ${e.message}`);
  }
  const publisher = spawnSync("mcp-publisher", ["validate", file], { encoding: "utf8" });
  if (publisher.error) console.log(`skip ${file}: mcp-publisher not installed`);
  else if (publisher.status === 0) console.log(`ok   ${file} (mcp-publisher validate)`);
  else {
    failed += 1;
    console.log(`FAIL ${file}: ${publisher.stdout}${publisher.stderr}`);
  }
}
process.exit(failed ? 1 : 0);
