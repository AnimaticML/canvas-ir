# Breakable wall

Open [Breakable](https://animaticml.github.io/canvas-ir/?breakable) in the main
Playground. **Gentle push** stops the tile at the wall. Select **Reset board**
and then **Strong push** to open a passage and watch the tile cross it.

The scene's `.world` defines the wall ID, intact width, passage width, depth,
height and impact threshold. Havok supplies the actual contact impulse.
When it reaches the threshold, the host removes the middle collider after
the physics step. The preview draws the remaining segments under the same
authored wall ID. It uses the same dimensions as the rigid bodies. The finish extends past the far face
of a deeper wall by enough distance for the full tile to clear the passage.

**Save .world** exports the authored board. The tile's current position and
damage are runtime state. **Open .world** and **Reset board** both start with
the authored wall. After a strong push, **Keep the passage open** commits the
break to the document: it sets the wall's `broken` property and pins the wall
at `canvas-ir.breakable` 1.1, so reset, save and reopen start with the passage
open. A host that installs only version 1.0 reports the newer pin, keeps the
data and refuses to change the wall, while other edits still work (see
[component pins](world-document.md#component-pins)).

The [headless Havok test](../packages/world-example/test/breakable.test.ts)
checks both impacts, a changed authored threshold, a real crossing and reset.
The browser review checks the visible segments and tile position.

```sh
bun test packages/world-example/test/breakable.test.ts
bun run --cwd packages/playground build
bun run --cwd packages/playground scripts/check-world-review.ts
```
