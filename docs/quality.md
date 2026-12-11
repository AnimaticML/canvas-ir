# Quality contract

The code quality standard shared with ml-collab-codec (its `docs/development/code-quality-adoption.md` and the
configuration companion), applied to this repo. This file records what is enforced, how, what is not yet, and why.
Design principles are in [code-style.md](code-style.md); commands are in the [README](../README.md#development).

## Modules

| Module                   | State        | Notes                                                                                                  |
| ------------------------ | ------------ | ------------------------------------------------------------------------------------------------------ |
| Core quality             | adopted      | Limits, analyzers, gate and report below.                                                              |
| Bun/TypeScript           | adopted      | Bun 1.4.4 (`.bun-version`), TypeScript 5.8.3, Node 22 for Knip.                                        |
| React                    | adopted      | Only `@canvas-ir/toolkit/react` and its example: hooks and strict JSX accessibility rules.             |
| Vite                     | inapplicable | Pages are bundled by `Bun.build` (`packages/playground/build.ts`).                                     |
| CSS/design tokens        | deferred     | Styles are small inline `<style>` blocks in the demo pages; canvas drawing is not CSS.                 |
| Localization             | inapplicable | English-only developer tools. Product interfaces follow the host's language support.                   |
| Browser verification     | adopted      | Automated browser checks use Chromium. Verify the browsers and devices needed by each product journey. |
| Real-service integration | scenario     | Use local room tests during development and verify published services through the user journey.        |
| Workspaces/publication   | adopted      | Workspace packages follow layer rules. The World format is published through the Animanta catalog.     |
| Independent CI           | adopted      | `.github/workflows/ci.yml`, budget in its header.                                                      |

## Static checks

- **Types:** `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax` (`tsconfig.base.json`). Every package's tests, benches, scripts and
  examples are in its tsconfig; `tsconfig.json` covers `tools/` and the lint config.
- **Lint** (`eslint.config.ts`): `@eslint/js` recommended and typescript-eslint `strictTypeChecked`, unused disable
  directives and inline configs fail, warnings fail (`--max-warnings 0`). Limits, excluding blank lines and comments:
  300 lines a file, 40 a function, complexity 8, block nesting 2, callback nesting 2, 3 parameters. Also `eqeqeq`,
  `curly`, no nested ternaries, type imports as their own `import type` declarations, no focused tests, names in
  camelCase, PascalCase or UPPER_CASE of at least three characters, a blank line between class members, and the local
  `top-level-spacing` rule (a blank line between top-level declarations, imports and overload groups excepted).
- **Formatting:** Prettier, the codec's `.prettierrc.json` (print width 100). Generated data is listed in `.prettierignore`.
- **Unused code:** Knip over every workspace's real entries (HTML page scripts, tests, benches, scripts, examples).

## Architecture

`tools/architecture.ts` runs dependency-cruiser twice, on the runtime graph and with type-only imports, and fails on:
cycles, unresolved imports, imports a `package.json` does not declare, shipped `src` importing tests, examples,
benches, scripts or `tools/` (the pixel harness excepted, which is a test package), relative imports that leave their
package, and imports across layers:

| Package                                           | May import                                                 |
| ------------------------------------------------- | ---------------------------------------------------------- |
| core                                              | nothing                                                    |
| motion, world-document                            | nothing                                                    |
| text, vectorize, physics, three, babylon, toolkit | core                                                       |
| observation                                       | core                                                       |
| runtime                                           | core and physics for the example                           |
| world-example                                     | core, physics, runtime, observation, world-document, three |
| pixel                                             | core, text, vectorize                                      |
| playground                                        | every package but pixel (it is the composition root)       |

A new package gets a row in `tools/architecture-rules.ts` (`LAYERS`); an unlisted package is unconstrained there, so
the row comes with the package.

## Exceptions and existing debt

- **Lint baseline** (`eslint-suppressions.json`, ESLint's bulk suppressions): 10,584 findings in 207 files existed when
  the rules were adopted. Each file may keep at most its recorded count per rule; a new finding fails, and a fixed one
  fails until `bun run lint:prune` removes it from the file, so the count only goes down. The baseline is debt, not an
  exception: remediation is complete when the file is empty. Fixing the toolkit and motion packages comes first.
- **Library entry exports:** Knip's `includeEntryExports` is on for the playground, pixel and tools, and off for the
  library packages, whose entry exports are their public contract for the apps built on them (Harmonica, ML Painter).
- **`skipLibCheck`:** kept. `bun-types` 1.2 and `@types/node` 26 (pulled in by the lint tools) declare the same globals
  differently. First-party code is fully checked.
- **Naming:** `x y z w h dx dy dz dt i j k n t id ok to at op` are allowed short names (coordinates, sizes, deltas,
  indices, time, a drawing op).
- **Inline styles:** the React stage (`BoardStage`) positions its canvases with inline styles: structural geometry.

## The gate

`bun run check` runs, in order, stopping at the first failure with its exit code: frozen install, type check, lint,
architecture, unused code, format check, native tests (`unit` and `tooling` scopes), browser checks, production build.
`bun run check:core` is the same without the browser stage. Each run writes `local-artifacts/check-report.json`
(profile, commit, dirty worktree, expected stages, each stage's status and duration); it is written as incomplete
first and marked complete, and passed, only when every stage passed. CI uploads it.

## Tests

`bun tools/test.ts unit|tooling|all` runs Bun-native tests by scope; an unknown or empty scope fails. `tooling` proves
the enforcement: the lint config on valid and invalid fixtures for every limit and syntax rule, the formatter through
its API and the real CLI, the spacing rule, the architecture rules on a clean and a broken tree, and the gate's
short-circuit, exit codes, spawn failures and report. During development, `bun test` (or one file) and the affected
browser check are enough; the full gate runs before pushing to main and in CI.

## Product verification

Use the full journey in the corresponding [product scenario](design.md#what-people-can-do-with-the-finished-product).
Start in the intended published interface with realistic materials, the required access and the intended devices.
Finish with the saved, shareable, playable or viewable result promised by the scenario. Exercise reopen, access
boundaries and device handoffs when they are part of the journey. The agent verifies and fixes the known gaps
before inviting the user to try the result.

Record the direct product URL and verified journey in the outcome issue and update [product status](roadmap.md).
Keep reproducible tests and deployment evidence in GitHub Issues. Public browser demos can also have direct HTTPS
links in their technical guides. Check those routes and deployed assets in Chromium. Use them as engineering
evidence for the contract they cover.
