# Playground lighting experiment

Open the [lighting experiment](https://animaticml.github.io/canvas-ir/?lighting)
from the main Playground. The floor loads an offline-baked tile texture as
an emissive material. The movable sphere responds to a real-time point light.
Turn **Live light** off or move the lamp to compare the two contributions.

**Save .world** writes the board in the `canvas-ir.lighting@1` profile: the
floor and the sphere as `mesh` elements (the floor textured by its resource
reference), and the sky and the lamp as `light` elements, with their authored
positions. **Open .world** restores them. A board saved before these
components, with `baked-floor`, `movable` and `point-light` entities, opens
and is saved in the new form. The preview's light
switch belongs to the viewer and only changes the live rendering. The scene
uses the bundled PNG, so a reopened file can resolve its bake from the same
Playground base path. Imports are validated against the editable range
before replacing the scene. The lamp can move from −3 to 3 and the piece
from −2 to 2 along the x axis.

The browser check compares sampled floor and sphere pixels before and after
changing the lamp, then reopens the saved scene. It reports timing for 24
lamp-position updates with a 390 × 844 viewport and 4× Chromium CPU throttling.
The measurement includes drawing and a one-pixel readback on the emulated
profile. One local run measured a median of 23.3 ms and a p95 of 58.2 ms.

```sh
bun test packages/playground/test/lighting.test.ts
bun run --cwd packages/playground build
bun run --cwd packages/playground scripts/check-world-review.ts
```
