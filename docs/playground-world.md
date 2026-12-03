# Playground World migration

The [main Playground](https://animaticml.github.io/canvas-ir/) uses its
existing Toolkit board to restore a saved scene. **Save Playground .world**
exports the current placements and drawing groups as Codec-backed entities.
**Open Playground .world** validates the file before asking to replace the
board stored in the browser. Local saves use the same Codec source. The first
open migrates the browser's Layout v1 data and retains the original value as
a fallback until **Reset layout** clears both saves. The file lists the
authored sample and widget inventory, including unmodified placements. Files
with unsupported resource, view, camera or component declarations are
rejected before replacing the browser's active board.

| Content                        | Current file behavior                                             | Remaining authoring work                                                |
| ------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Bundled samples                | Authored sample references, placements and records of deletions   | Add authoring operations for sample instances                           |
| Desktop icons and demo windows | Authored widget references and icon and window placements         | Store component-specific parameters                                     |
| Drawings and connectors        | Drawing groups keep their IR IDs and connector metadata           | Share more component operations through the document API                |
| Live demos                     | Existing hosts restore interaction when their controls are opened | Add authored parameters and component references for each migrated demo |

For authored drawing groups, `window.playgroundWorld` exposes `list()`,
`read(id)`, `add(irDocument)`, `move(id, { x, y })` and `remove(id)`.
The coordinates passed to `move` place the top-left of the drawing's geometry
bounds. Use the drawing's root group ID for later operations. `add` validates
a single-group-root Canvas IR document and returns its root ID. These
operations use the live Toolkit board and its autosave. Use
`readComponent("icons:morph")` to inspect a widget reference and placement
by its stable authored ID. Live demo state,
viewport and selection belong to their browser hosts.

Run the native layout checks in `packages/playground/test/board-layout.test.ts`.
The browser check exercises migration, programmatic edits, reload, .world
export and import, and a live demo on the main Playground.

```sh
bun run --cwd packages/playground build
bun run --cwd packages/playground scripts/check-world-review.ts
```
