# Contributing

Thanks for helping. This repository holds the Newsmesis SDK, CLI, MCP server, agent skills and registry metadata.

```bash
npm ci
npm run build
npm test          # builds, then runs vitest with mocked fetch; no network
npm run lint      # strict type check
npm run smoke     # optional: read-only calls to https://newsmesis.com
```

- Node 20 or newer. TypeScript strict, ESM.
- Keep the `newsmesis` SDK free of runtime dependencies.
- `npm pack` and `npm publish` rebuild `dist/` first (`prepack`), so a missing or old build is never shipped.
- Add a test with every behaviour change. Tests inject `fetch` or use the in-memory MCP transport; they never call the network.
- Skills in `skills/<name>/SKILL.md` follow the [Agent Skills format](https://agentskills.io): front matter with `name` (same as the folder) and `description`, then instructions. Use absolute https://newsmesis.com URLs.
- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(sdk): ...`, `fix(cli): ...`, `docs: ...`).
- Describe only what the live API does. See https://newsmesis.com/en/developers.

Open an issue before large changes. By contributing you agree your work is released under the MIT license.
