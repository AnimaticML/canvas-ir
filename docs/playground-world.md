# Playground World migration

The [main Playground](https://animaticml.github.io/canvas-ir/) uses its
existing Toolkit board to restore a saved scene. **Save Playground .world**
exports the current placements and drawing groups as Codec-backed entities.
**Open Playground .world** validates the file before asking to replace the
board stored in the browser. The browser continues to read Layout v1 so
existing saved boards can be opened and exported.

| Content                        | Current file behavior                                                  | Remaining authoring work                                                |
| ------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Bundled samples                | Stable placement entries and records of deleted samples                | Represent the bundled catalog and item creation explicitly              |
| Desktop icons and demo windows | Stable placement entries keyed to the existing controls and demo hosts | Store authored component references and window configuration            |
| Drawings and connectors        | Drawing groups keep their IR IDs and connector metadata                | Edit, add and remove through a shared document API                      |
| Live demos                     | Existing hosts restore interaction when their controls are opened      | Add authored parameters and component references for each migrated demo |

Codec round trips for the layout bridge run in
`packages/playground/test/board-layout.test.ts`.
