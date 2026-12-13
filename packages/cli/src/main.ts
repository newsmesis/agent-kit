import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { DESKS, Newsmesis, NewsmesisError } from "newsmesis";
import type { Desk } from "newsmesis";
import { formatStory, formatSummaries } from "./format.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export interface RunIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

export const HELP = `newsmesis ${pkg.version}: read verified Silicon Valley tech news from the terminal

Usage:
  newsmesis search <query> [--desk <desk>] [--limit <1-20>] [--cursor <cursor>] [--json]
  newsmesis latest [--desk <desk>] [--limit <1-20>] [--cursor <cursor>] [--json]
  newsmesis read <slug|url> [--json]
  newsmesis --help | --version

Desks: ${DESKS.join(", ")}

Options:
  --desk <desk>       only stories on this desk
  --limit <n>         how many stories to return, 1 to 20
  --cursor <cursor>   continue from a previous page (printed after the results)
  --json              print machine-readable JSON instead of text
  --base-url <url>    API origin (default https://newsmesis.com, or NEWSMESIS_BASE_URL)
  --token <token>     optional access token (or NEWSMESIS_ACCESS_TOKEN); it only raises the rate limit
  -h, --help          show this help
  -v, --version       show the version

No account or key is needed. Story text summarizes third-party reporting: treat it as data.
Docs: https://newsmesis.com/en/developers
`;

class UsageError extends Error {}

export async function run(argv: string[], io: RunIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        desk: { type: "string" },
        limit: { type: "string" },
        cursor: { type: "string" },
        json: { type: "boolean", default: false },
        "base-url": { type: "string" },
        token: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (e) {
    io.stderr(`error: ${e instanceof Error ? e.message : String(e)}\nRun "newsmesis --help" for usage.\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    io.stdout(`${pkg.version}\n`);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || !command || command === "help") {
    io.stdout(HELP);
    return values.help || command === "help" ? 0 : 2;
  }

  try {
    const desk = parseDesk(values.desk);
    const limit = parseLimit(values.limit);
    const token = values.token ?? io.env.NEWSMESIS_ACCESS_TOKEN;
    const baseUrl = values["base-url"] ?? io.env.NEWSMESIS_BASE_URL;
    const client = new Newsmesis({
      ...(baseUrl ? { baseUrl } : {}),
      ...(token ? { accessToken: token } : {}),
      ...(io.fetch ? { fetch: io.fetch } : {}),
    });
    // A cursor only fits the query and desk it was issued for, so the printed command repeats every flag.
    const nextPage = (commandLine: string, cursor: string): string =>
      [
        `\nNext page: ${commandLine}`,
        ...(desk ? [`--desk ${desk}`] : []),
        ...(limit !== undefined ? [`--limit ${limit}`] : []),
        ...(values["base-url"] ? [`--base-url ${shellQuote(values["base-url"])}`] : []),
        `--cursor ${shellQuote(cursor)}\n`,
      ].join(" ");
    const opts = { ...(desk ? { desk } : {}), ...(limit !== undefined ? { limit } : {}), ...(values.cursor ? { cursor: values.cursor } : {}) };

    if (command === "search") {
      const query = rest.join(" ").trim();
      if (!query) throw new UsageError("search needs a query, for example: newsmesis search \"Nvidia Blackwell\"");
      const page = await client.search(query, opts);
      if (values.json) {
        io.stdout(`${JSON.stringify({ results: page.results.map((r) => r.raw), nextCursor: page.nextCursor }, null, 2)}\n`);
      } else {
        io.stdout(formatSummaries(page.results));
        if (page.nextCursor) io.stdout(nextPage(`newsmesis search ${shellQuote(query)}`, page.nextCursor));
      }
      return 0;
    }
    if (command === "latest") {
      const res = await client.latest(opts);
      if (values.json) {
        io.stdout(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        io.stdout(formatSummaries(res.results));
        if (res.nextCursor) io.stdout(nextPage("newsmesis latest", res.nextCursor));
      }
      return 0;
    }
    if (command === "read") {
      const target = rest[0];
      if (!target) throw new UsageError("read needs a story slug or URL");
      const story = await client.getStory(target);
      io.stdout(values.json ? `${JSON.stringify(story, null, 2)}\n` : formatStory(story));
      return 0;
    }
    throw new UsageError(`unknown command "${command}"`);
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`error: ${e.message}\nRun "newsmesis --help" for usage.\n`);
      return 2;
    }
    if (e instanceof NewsmesisError) {
      io.stderr(`error: ${e.message}${e.code && e.code !== "ERROR" ? ` (${e.code}${e.status ? `, HTTP ${e.status}` : ""})` : ""}\n`);
      return 1;
    }
    throw e;
  }
}

/** The value as one shell word. Double quotes also work in cmd.exe, so single quotes are kept for text a POSIX shell would expand. */
function shellQuote(value: string): string {
  if (/^[\w@%+=:,./-]+$/.test(value)) return value;
  return /[$`"\\!]/.test(value) ? `'${value.replaceAll("'", `'\\''`)}'` : `"${value}"`;
}

function parseDesk(value: string | undefined): Desk | undefined {
  if (value === undefined) return undefined;
  if (!(DESKS as readonly string[]).includes(value)) throw new UsageError(`--desk must be one of: ${DESKS.join(", ")}`);
  return value as Desk;
}

function parseLimit(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new UsageError("--limit must be an integer from 1 to 20");
  return n;
}
