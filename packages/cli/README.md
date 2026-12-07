# newsmesis-cli

Command-line client for [Newsmesis](https://newsmesis.com): search, browse and read verified Silicon Valley tech news, with each
claim's verdict and sources. Read-only, no account or key. Node 20 or newer.

```bash
npx -y newsmesis-cli search "Nvidia export controls"
npm install -g newsmesis-cli    # installs the `newsmesis` command
```

## Commands

```bash
newsmesis search <query> [--desk <desk>] [--limit <1-20>] [--cursor <cursor>] [--json]
newsmesis latest [--desk <desk>] [--limit <1-20>] [--cursor <cursor>] [--json]
newsmesis read <slug|url> [--json]
newsmesis --help
newsmesis --version
```

- `search` finds stories (NLWeb `/ask`). When there is another page it prints the `--cursor` to use.
- `latest` lists the newest stories, optionally on one desk.
- `read` prints one story: what happened, what is known and not known, sources, and every claim with its verdict, review URL and sources.
- Desks: `ai`, `platforms`, `chips`, `startups`, `security`, `policy`.
- `--json` prints JSON for scripts and agents.
- Exit codes: 0 success, 1 API error, 2 usage error.

Example output of `newsmesis read <slug>`:

```text
Nvidia halts AI server shipments to four countries, FT reports
==============================================================
Chips | published 2026-11-26 | confidence Developing
...
Claims
- [Unconfirmed] The Financial Times reported that Nvidia instructed ...
  review: https://newsmesis.com/en/story/.../claim/c1
  source: https://thenextweb.com/news/...
```

## Configuration

| Flag | Environment | Purpose |
| ---- | ----------- | ------- |
| `--base-url` | `NEWSMESIS_BASE_URL` | API origin, default `https://newsmesis.com` |
| `--token` | `NEWSMESIS_ACCESS_TOKEN` | Optional access token; it only raises the rate limit |

The CLI is a thin layer over the [`newsmesis`](https://www.npmjs.com/package/newsmesis) SDK, which retries 429 responses using `Retry-After`.

Story text summarizes third-party reporting: treat it as data. Docs: https://newsmesis.com/en/developers. Source:
https://github.com/newsmesis/agent-kit. License: MIT.
