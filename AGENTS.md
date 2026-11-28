# Agents

- Read [docs/quality.md](docs/quality.md) and [docs/code-style.md](docs/code-style.md) before changing code.
- Run `bun run check` before pushing to main; push only with it passing (the pixel harness can differ on a local
  Chromium; CI's is the reference).
- Never raise a limit, add a suppression or extend `eslint-suppressions.json` to get a pass. Fix the code, and run
  `bun run lint:prune` when a fix removes recorded debt.
- Work goes straight to main; no pull requests.
- Keep links to private resources out of the repo.
