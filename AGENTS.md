# Agents

Read [the product design](docs/design.md) and [what works today](docs/roadmap.md) before choosing work.
Read [quality](docs/quality.md) and [code style](docs/code-style.md) before changing code.

## Deliver user outcomes

- Start from a complete scenario in the design. A main GitHub Issue names the user's goal and the result
  they can get in the intended product. Use the existing outcome issue or create one for a distinct design
  scenario. Keep technical issues linked to the outcome they serve. Decide, revise and complete that work
  autonomously. Keep distinct experiments tied to a concrete user question.
- Own the scenario until it works. Passed tests, merged implementation and finished child issues are
  engineering evidence. If the journey still fails, find the missing work and continue under the same
  outcome. Choose routine design and architecture details yourself. Keep real external prerequisites
  scoped to the affected step and continue the work that can proceed.
- Verify the complete journey yourself on the intended published surface, using realistic or user-supplied
  materials, normal access and the expected devices. Keep technical evidence in the issue. Fixtures,
  prototypes and local tests are useful development evidence. The product demonstration is a direct link
  where the user can solve the real task. Ask for feedback on their experience using it.
- In [product status](docs/roadmap.md), list a scenario as available only after that verification. Describe
  product changes to the user as what they could accomplish before and what they can accomplish now.
  Include the usable link. Keep implementation details, test counts and issue activity in engineering
  records unless the user asks for them.
- In review, compare the published experience against [the design](docs/design.md). Look for incomplete
  journeys, missing or unsupported work and premature claims of readiness. Correct docs and issues
  directly. Keep the design faithful to the intended product.

## Repository rules

- Run `bun run check` before pushing to main; push only with it passing (the pixel harness can differ on a local
  Chromium; CI's is the reference).
- Never raise a limit, add a suppression or extend `eslint-suppressions.json` to get a pass. Fix the code, and run
  `bun run lint:prune` when a fix removes recorded debt.
- Work goes straight to main; no pull requests.
- Keep links and references to private resources out of the repo and public issues.
- Keep `README.md` unchanged. Use [docs/design.md](docs/design.md) as the design entry point and link
  supporting material from `docs/`.
