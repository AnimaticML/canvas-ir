# CanvasIR

CanvasIR is a stand-in for `CanvasRenderingContext2D` that records drawing instead of painting it. Code that draws to a canvas (an SVG-to-canvas renderer, a chart library, your own shapes, a text layout) can draw into it unchanged. The result is a typed, JSON-safe document that geometry queries, transforms, rendering and interaction can all work from, without a browser.

Design: [docs/design.md](docs/design.md). What comes next: [docs/roadmap.md](docs/roadmap.md).

**[World demos](https://animaticml.github.io/canvas-ir/world-demos/)** ·
[3D interview](https://animaticml.github.io/canvas-ir/world-demos/interview-3d.html) ·
[World document](https://animaticml.github.io/canvas-ir/world-demos/document.html) ·
[Cinema](https://animaticml.github.io/canvas-ir/world-demos/cinema.html) ·
[Observation](https://animaticml.github.io/canvas-ir/world-demos/observation.html) ·
[World actions](https://animaticml.github.io/canvas-ir/world-demos/play.html) ·
[World editor](https://animaticml.github.io/canvas-ir/world/)

Experimental **[motion](docs/motion.md)** (`packages/motion`, the playground's `motion.html`): what a camera sees of a person turned into a calibrated body, its bones' rotations and its hands, for any engine, with a lab that shows the camera and its landmarks, a rigged character driven by the solved body, and a timeline, and records, replays and compares takes with their camera pictures and labels; and a bench (`motion-bench.html`) that renders a rigged human through each camera setup and scores the tracker and solver against the true bones, and trains a correction of the tracker's 3D points from it.

Experimental **[AR mode of the original Babylon demo](docs/ar-table.md)** (`ar.html`) runs the same `startBabylon` scene, board, controls, crates, balls, and Havok bodies over a full-screen camera. ArUco places it relative to a group of markers; MediaPipe touch calibration and pinch gestures drive the original components and physics. Interaction traces capture concrete success/failure reasons without a diagnostic dashboard.

**[Toolkit](docs/toolkit.md)** (`packages/toolkit`): what apps built on CanvasIR were each writing around it, taken out of the playground: a viewport that pans and zooms about a point within limits, pointers made into taps, drags and pinches, a canvas kept at device pixels and drawn once a frame, actions shared by clicks and the accessibility mirror, cards of controls over the board, window parts, connectors that hold on to what they join, drawing tools, and a `Board` that puts them together (picking, outlines, dragging with snapping, the lasso, the tools, arrows, pinch, wheel pan and zoom, the frame loop), with a toolbar and an inspector made of panels any board can have, with the document and its meaning left to the app. A host can pass in its own text input and theme, and every part disposes what it put on the page. Each part can be imported on its own (`@canvas-ir/toolkit/playback`), and `@canvas-ir/toolkit/react` gives a React hook that makes a board when its stage mounts and disposes it when it unmounts. The playground is a host of a `Board`, and `packages/toolkit/example` has pages built only on its public exports: cards with a document of their own, a board with its own document and undo, and a board in a React app.

## Development

Bun 1.4.4 (`.bun-version`) and Node 22. `bun run bootstrap:codec` and `bun install --frozen-lockfile`, then:

- `bun run check`: the full gate (types, lint, architecture, unused code, formatting, tests, browser checks, build), with a report in `local-artifacts/check-report.json`; `bun run check:core` skips the browser stage.
- `bun test` while working; `bun run lint`, `bun run format`, `bun run typecheck` one at a time.

What is enforced and the debt still recorded: [docs/quality.md](docs/quality.md). Design principles: [docs/code-style.md](docs/code-style.md).

## World documents and simulation

[Build the editable world and simulation library](https://github.com/AnimaticML/canvas-ir/issues/8) tracks the execution library and worked examples. The [Codec-backed world document](docs/world-document.md) defines the authoring format. The [world runtime guide](docs/world-runtime.md) covers the execution, observation and integration examples.

- [World document schema and Codec integration](https://github.com/AnimaticML/canvas-ir/issues/4)
- [Clocks, event delivery and simulation advancement](https://github.com/AnimaticML/canvas-ir/issues/5)
- [Runtime observation and source identity](https://github.com/AnimaticML/canvas-ir/issues/6)

The [editor Toolkit](docs/toolkit.md) is available today.

## Status

All five phases: recording, the IR, serialization and replay; geometry queries; the full Canvas 2D drawing API; rich text layout; groups, events and SVG export, with a playground.

| Works now                                                                                                                                   | Not yet                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Paths with the spec's construction rules, including `arc`, `arcTo`, `ellipse`, `roundRect`, and `Path2D` with SVG path data                 | Pixel access: `getImageData`, `putImageData`, `createImageData`                       |
| `fill`, `stroke`, `clip`, the rect helpers, `isPointInPath`, `isPointInStroke`                                                              | Patterns or gradients made by another context                                         |
| Colors (normalized like browsers), gradients and patterns                                                                                   |                                                                                       |
| `drawImage`, `fillText`, `strokeText`, `measureText`; images hit-test by their opaque pixels when traced                                    |                                                                                       |
| All transform calls, `save`/`restore`/`reset`, line styles and dashes, alpha, compositing, shadows, filter, image smoothing                 | Canvas composite operations other than source-over and the blend modes, in SVG export |
| Replay onto any real 2D context; validated JSON round trip                                                                                  |                                                                                       |
| A renderer that redraws only what changed, culls what is out of view, caches layers while dragging and simplifies what is too small to see  |                                                                                       |
| Groups, an event router with capture and bubbling, components drawn from state, SVG export                                                  |                                                                                       |
| Morphing between drawings; HTML and WebGL elements placed in drawing order; an accessibility tree                                           |                                                                                       |
| Live transforms, a Flash-style timeline (clips, motion tweens, labels, frame scripts), 2D physics with planck.js                            |                                                                                       |
| Rich text layout: paragraphs, headings, lists, mixed fonts, decorations, links, any-shaped containers, obstacles, bidi, caret and selection |                                                                                       |
| Geometry: exact bounds, hit tests, rect and lasso queries, closest point, intersections, anchors, snapping, outline offsetting, moving ops  |                                                                                       |
| Connected regions of a labeled image, traced with shared borders that tile it; vectorizing to a fixed palette with its index map            |                                                                                       |

Unsupported calls throw `UnsupportedCanvasCallError` rather than silently drawing nothing.

All of it is checked in headless Chromium. Every fixture in [`packages/pixel`](packages/pixel/src/fixtures.ts), and every SVG in its [corpus](packages/pixel/corpus) drawn by [canvg](https://github.com/canvg/canvg), is drawn directly and also recorded, serialized, parsed and replayed, and the two canvases must match pixel for pixel. Hit tests on the same drawings must agree with Chromium's own `isPointInPath` and `isPointInStroke` everywhere away from an edge, and with the pixels painted for images and text. Each drawing's SVG export, rendered by Chromium, must match its replay everywhere away from anti-aliased edges. Rich text laid out by `@canvas-ir/text` must wrap where Chromium's DOM layout wraps the same paragraphs, with lines at the same heights and the same horizontal extents, in Latin, CJK, Thai, Arabic, Hebrew and mixed-direction text, and its underlines, line-throughs and overlines must land within a pixel of the DOM's in every fixture font. Traced image outlines, under transforms, crops and smoothing, must hit-test exactly where Chromium paints the image opaque, away from the outline. After random edits to a board of every fixture, the renderer's partial redraws must match a full replay away from anti-aliased edges, and its cached layers within rounding; a drag on a 10,000-op board must stay under a 16 ms frame. A benchmark keeps every query on a 10,000-op board, and text layout around a traced outline, under budget (`bun run bench`).

## Use

```ts
import { RecordingContext, Scene, replayDocument, serializeDocument } from "canvas-ir";

const ctx = new RecordingContext();
ctx.translate(50, 50);
ctx.beginPath();
ctx.arc(0, 0, 20, 0, Math.PI * 2);
ctx.fillStyle = "#0ea5e9";
ctx.fill();
ctx.drawImage(img, 0, 0); // stored by reference: { src, width, height }
ctx.fillText("Hi", 10, 80); // measured when drawn, so geometry needs no fonts

const doc = ctx.getDocument();
const json = serializeDocument(doc);

// Later, in a browser; images are looked up by the src they were recorded with:
replayDocument(canvas.getContext("2d")!, doc, { images: (src) => imageCache.get(src) });

// Anywhere, no browser needed:
const scene = new Scene(doc);
scene.hitTest({ x: 55, y: 50 }); // [{ id: "o0", op }], topmost first
scene.bounds("o0"); // { x: 30, y: 30, width: 40, height: 40 }
scene.queryRect({ x: 0, y: 0, width: 100, height: 100 }); // ["o0"]
scene.transform("o0", { a: 1, b: 0, c: 0, d: 1, e: 10, f: 0 });
scene.queryPolygon(lassoPoints); // ops a lasso touches ("enclosed" for inside only)
scene.intersections("o0", "o1"); // where two outlines cross
scene.anchors("o0"); // vertices, midpoints, centers, extremes, box points
scene.snap(pointer, { radius: 8, exclude: ["dragged"] }); // { point, kind, ids, distance } or null
```

## Groups, events and SVG

`beginGroup` and `endGroup` are extension calls on the recording context. Ops drawn between them belong to the group, groups nest, and a group can carry JSON `meta`. Hits report the op and its group chain, and the scene can bound, move and remove a group as one object. `scene.replaceGroup(id, document)` swaps a group's drawing for a newly recorded one in place, in drawing order, with nested ids prefixed by `id/`: that is how a component that draws itself into a group redraws after a change. Groups are separate from `save`/`restore`.

```ts
import { EventRouter, toSVG } from "canvas-ir";

ctx.beginGroup({ id: "badge", meta: { source: "badge.svg" } });
// ...draw...
ctx.endGroup();

const router = new EventRouter(scene, { view }); // view: world to host pixels
router.on("badge", "drag", (e) =>
  scene.transform("badge", { a: 1, b: 0, c: 0, d: 1, e: e.delta!.x, f: e.delta!.y }),
);
router.on("*", "click", (e) => console.log(e.target, e.path)); // op id, then its groups
canvas.addEventListener("pointerdown", (e) => router.pointerDown({ x: e.offsetX, y: e.offsetY }));
// ...and pointerMove, pointerUp, pointerLeave, pointerCancel (a pinch or pointercancel: no click), wheel, keyDown, keyUp

const svg = toSVG(scene.document, { width: 800, height: 600 });
```

The router dispatches `down`, `up`, `click`, `dragstart`, `drag`, `dragend`, `wheel`, `keydown` and `keyup` like the DOM: capture from `"*"` and the outermost group down to the op, then bubbling back up, with `stopPropagation`. `enter` and `leave` go to each op and group the pointer crosses and don't bubble. Hover and selection state stay with the host.

SVG export keeps arcs and ellipses as elliptical arcs under any transform, and writes groups as `<g data-group>` with their meta. Where SVG has no equal it draws the nearest thing: a conic gradient is a CSS `conic-gradient`, `clearRect` masks out what came before it, and shadows are filters drawn under the shape. Images are referenced by `src`, or by whatever `images` maps it to; an SVG shown with `<img>` needs data URLs.

### Components

A component is an interactive object drawn from state: a button, a knob, a link that highlights on hover. It owns a group, and draws it again through `replaceGroup` whenever its state or its pointer state changes. The ops are output, like pixels; what you change is the component's state, or your own document's object that a component draws.

```ts
import { Components } from "canvas-ir";

const components = new Components(scene, router, { onChange: () => render() });
components.mount({
  id: "save",
  state: { saved: false },
  cursor: "pointer",
  draw: (ctx, state, ui) => {
    // ui: { hovered, pressed, focused, hoveredParts } — hoveredParts names the inner groups under the pointer
    ctx.fillStyle = ui.pressed ? "#1d4ed8" : ui.hovered ? "#3b82f6" : "#2563eb";
    ctx.fillRect(0, 0, 90, 30);
  },
  on: {
    click: (e, c) => {
      c.setState({ saved: true });
      e.stopPropagation();
    },
  },
});
components.move("save", { a: 1, b: 0, c: 0, d: 1, e: 40, f: 0 }); // moves it now and in later drawings
canvas.style.cursor = components.cursor ?? "";
```

Handlers run in capture, before the board's own listeners, so a knob that stops its drags keeps them from moving it. Presses, drags and keys keep reaching a component that redraws mid-gesture under new op ids. A group whose meta has `hitArea: true` makes transparent shapes hit targets (a slider's grip); one with `snap: false` is never snapped to, and `snap` also takes a `filter`. One with `hit: false` is never hit, so a click goes to what lies under it: a map's roads and names over its countries.

### Virtual groups

A `VirtualGroup` is a group too big to record whole: a table of a million rows, a long log, a chart of millions of points. It records only the part of its extent that shows, plus some overscan, and records again when what shows moves past what it drew. Rendering, hit tests, events, the accessibility mirror and export see ordinary ops in an ordinary group, so they all work on the drawn part without knowing about the rest. Clipped (as a scroll container is), it draws exactly what shows, and only the ops crossing the edge carry the clip.

```ts
import { VirtualGroup } from "canvas-ir";

const rows = new VirtualGroup(scene, {
  id: "rows",
  extent: { x: 0, y: 0, width: 860, height: 1_000_000 * 28 },
  draw: (ctx, window) => {
    for (let r = Math.floor(window.y / 28); r * 28 < window.y + window.height; r++) {
      ctx.beginGroup({ id: `r${r}` }); // stable ids: events and selection follow the row across redraws
      ctx.fillText(`Row ${r + 1}`, 10, r * 28 + 18);
      ctx.endGroup();
    }
  },
});
// Scrolled inside a 476-pixel box at (x, y): the transform places the content, the box clips it.
rows.show({
  transform: { a: 1, b: 0, c: 0, d: 1, e: x, f: y - scroll },
  visible: { x, y, width: 860, height: 476 },
  clip: true,
});
```

`window`, `bounds` (the whole extent where it is placed), `refresh()` after the data changed, `update(spec)` and `bind(scene)` for a rebuilt scene. Recording and swapping in 18 rows of 8 ops takes under a millisecond in Bun, however many rows there are; the playground's million-row table is the demo: sorting, range selection, copying as tab-separated text, and the keyboard. A view's `detail` is a level of detail of the host's choosing, passed to `draw` as its third argument; the group draws again when it changes. The playground's chart of ten million readings passes the log2 of readings per screen pixel: above one it draws a bar per pixel from a min/max pyramid, below one a line, and zoomed in far enough a dot per reading that the board's tooltip reads.

`packages/playground` puts this together: sample SVGs drawn through canvg, rich text (with decorations and a link that highlights on hover, in a circle, and flowing around a shape that re-lays it out as you drag it), a knob, a slider and a button built as components that change the wrapped text, canvas shapes, D3 and Chart.js charts, a day-to-night morph, a pelican riding a bicycle (eight drawn poses per pedal turn, morphed into every frame between), a physics sandbox of crates, balls and stars to throw around, a force-directed graph, a table of a million rows, a chart of ten million points, a galaxy of 1.7 billion stars that zooms from the whole of it to a planet's face, a world map of countries, cities, rivers and roads from Natural Earth that pins Wikipedia's articles about the places in view when zoomed in close and reads them beside the map, following their links, all of War and Peace to read, search, select, copy and lay out again at another size, the Universal Declaration of Human Rights in 529 languages and 41 scripts read the same way, an HTML form and a WebGL cube embedded on the board, and pen, rectangle, ellipse, text and arrow tools, on one board, with snapping settings, hover and selection outlines, dragging, zoom and pan, SVG and Canvas IR export, a Devtools panel and an accessibility tree. The page is one board you pan and zoom. It works like a desktop on a surface you zoom instead of scroll. It is laid out as a collage rather than on a grid, since on a surface with no edge things are put down once and stay: reading in one corner, the studio's drawings and animations in another, the data in a lab, the map and the stars out there, the toys in a box, each corner named in marker, and in the middle a flowchart of a day at this desk, drawn with the board's own notes and arrows, pointing at the icons to open when you wake up, are bored, have a deadline or feel small (`src/collage.ts`). The arrows are connectors (`packages/toolkit/src/connectors.ts`): each end holds on to what it was drawn to (a note or any drawing, content, a window, an icon) and the arrow is drawn again, edge to edge with its bow and wobble, whenever one of them moves; the **Arrow** tool (A) draws one from one thing to another, and an end dropped on empty board stays loose. A connector keeps what it joins in its group's meta, so it is saved and exported like any drawing. Drawings, text and charts lie on it from the start and explain themselves, with no icons. Each demo is an icon beside the place its window lives: pressing it opens the window there and flies there, a dot under the icon shows the window is open, and pressing the icon again, or the round close button in the window's title bar, closes it. Every demo has a window: the table, chart, galaxy, map and readers draw their own frames, and the drawn demos (the pelican, physics, the graph, the morph and paint by numbers) get a frame around the drawing and its controls, which all move as one when dragged. The windows are pinned to the surface, not the screen, so they pan and zoom with everything else. Whatever is moved (content, windows, icons, which are dragged like the rest), drawn with the tools or deleted is kept in the browser, so the board opens as it was left; **Export layout** saves that as a file and **Reset layout** goes back to the collage. The controls are cards on the board, a playground card of tools and actions and a scrolling inspector, drawn from widgets built as components (the toolkit's `controls.ts` and `cards.ts`) in a scene of their own over the board's, so they move with the view but stay out of the drawing and its exports. One hidden textarea takes typed text. It renders through `Renderer` and shows what each frame redrew; a button adds 10,000 shapes to try it on a big board. Its **Drawings in 3D** page puts components on three.js meshes (see above). Its **Pelican Ride** page is a small game built the same way: the pelican pedals a bicycle on sprung wheel joints over hills, crates and lakes, flaps over the water and catches fish. It is published from main at [animaticml.github.io/canvas-ir](https://animaticml.github.io/canvas-ir/), where the map can reach Wikipedia. Run it with `bun run --cwd packages/playground dev`, or build self-contained files with `bun run --cwd packages/playground build` (`dist/index.html`, `dist/game.html`, `dist/space.html` and `dist/babylon.html`, with Havok's `dist/HavokPhysics.wasm`, with the map's data in `dist/world.bin` the novel in `dist/war-and-peace.txt` and the declaration in `dist/udhr.txt` beside them). The map is made with [Natural Earth](https://www.naturalearthdata.com), public domain, draws [OpenStreetMap](https://www.openstreetmap.org/copyright) close in from [OpenFreeMap](https://openfreemap.org)'s vector tiles (© OpenMapTiles © OpenStreetMap contributors), and asks the English [Wikipedia](https://en.wikipedia.org)'s API for its articles as you look (their text is CC BY-SA); `bun run --cwd packages/playground scripts/build-map.ts <folder>` packs its GeoJSON again. The novel is Louise and Aylmer Maude's translation, public domain, from Project Gutenberg's plain text, which `scripts/build-book.ts` turns into a paragraph per line. The declaration comes from the [UDHR in XML](https://efele.net/udhr) project's translations, packed by `scripts/build-declaration.ts` into `dist/udhr.txt`.

## Drawings in 3D

`@canvas-ir/three` puts scenes on [three.js](https://threejs.org) meshes and gives one `EventRouter` both. A `Surface` draws a scene into a canvas that a mesh shows as its texture, repainting only after it changed. A `World` is what the router picks from in place of a scene: it casts the camera's ray, lets the nearest mesh take the hit, and where that mesh carries a surface it hit-tests the drawing at the texture pixel under the ray. So a click on a button drawn on a tilted panel has the path button op, button group, panel mesh, stand: it bubbles out of the drawing into the 3D objects that hold it, and a click on a plain mesh goes to the mesh by its `name`. Components work on a surface unchanged, and their events come in the drawing's own units however the panel is turned, through the router's `Pickable.pointAt`; a drag that leaves a flat panel goes on in its plane. A plane surface stays sharp up close: a `Focus` measures, each frame, which part of it the camera sees and how many screen pixels a unit of it covers there, and the surface draws only that part, at that detail in steps of two, with a margin, adding detail only once the view has rested for 150 ms, so walking up to a board costs no redraws until you stop (`sharp: false` turns it off; `maxSide`, `maxPixels` and `maxScale` bound it). 3D objects get components of their own: `Objects` (in `canvas-ir`, for any engine) mounts a three.js object, a Babylon node or anything with a name, by its name, with a state, a cursor and a `draw(object, state, ui)` that sets its materials or transforms whenever the state or its pointer state (hovered, pressed, focused, and `hoveredParts`, the named parts under the pointer, such as a stand's legs) changes, and its handlers get the router's events while it is on their path, before the router's other listeners, so a drag it takes doesn't also turn the camera. `Objects` and `Focus` are engine-neutral and live in `canvas-ir`; only the ray and the texture are per engine. `@canvas-ir/babylon` is the same for [Babylon.js](https://www.babylonjs.com): a `Surface` on a `DynamicTexture` (shown unlit, as a screen, or lit with `unlit: false`), and a `World` that picks with Babylon's rays and texture coordinates, reading any flat mesh's plane and uv mapping from its vertices so drags go on past its edge. Physics engines sit beside it. The playground's **The board in 3D** page lays the playground's whole board flat as the floor of a room under [Havok](https://github.com/BabylonJS/havok), with a Goldberg machine standing on it (`src/machine.ts`): **Run the machine** lifts a gate, a ball rolls down two ramps into a curved line of dominoes, and the last domino knocks a second ball across the table onto the Physics icon, which opens its window. Physics goes in fixed steps of 1/60 s whatever the frame rate, and the moving parts are made again for each run, taken apart in the reverse of the order they were made so Havok gives them back the same slots, so every run repeats to the bit: the same positions at the same step, run after run and after a reload. Three crates and two balls lie in front of it, and its balls and dominoes are picked up and thrown like them, before a run, during it or after, to knock it down by hand or set it off early; **Run the machine** sets it all back and starts again. It opens from the playground's own **View in 3D** button, at the bottom of the page, or its card's **The board in 3D**, in 2D first, the playground itself, at the view it was showing, with each crate and ball drawn on the board as its footprint, seen from above, moving as the physics moves it; dragging a footprint drags the ball. **View in 3D** starts the 3D camera straight above the part of the board in view, at the size it's shown, fades the page out and tilts down into the room, so the board becomes the floor without a jump; **Look from above** flies back above it. The floor draws the page's scenes with renderers of its own, in two layers of 1024-pixel tiles: the whole board at a modest detail, refreshed at most a few times a second and only in the tiles a change touches, and the part near the camera at the detail the view needs, from a `Focus` clipped to around where the camera stands. The board lies on a table with edges and legs in a darker room, and a crate or ball that rolls off the edge lands on the room's floor and comes back a moment later. A press on something drawn on the table goes to the page at that board point, so the icons, cards and demos work underfoot. Navigation turns around a pin: a click on empty table sets it there, with the last few kept as grey markers to jump back to; a drag orbits it, a right or middle drag (or Shift) slides along the table, and the wheel zooms toward the point under the pointer. On a touch screen two fingers slide, pinch toward their midpoint and twist. A double click on a thing flies in front of it, a double click on the table (or Escape, or **Look from above**) flies straight above that spot and drops back into the 2D page at the same scale. WASD or the arrows slide, Q and E turn, R and F tilt, and **Fly** shows two thumbsticks, the same ones as the Drawings in 3D page, to move and look freely. A double click on a demo window's title bar lifts it off the table as a tablet: a thin slab that stands up facing you, its face drawn by renderers of its own from the window's part of the board, with the empty place it left marked on the table. Everything on its face works as on the board, its title bar carries it over the table (with Shift or the right button, turns it), the wheel over its face, or a pinch there, zooms into what it shows (a title bar of its own keeps its name and the zoom in sight), while the map, the stars and the rows keep the wheel for themselves; on a touch screen two fingers on its title bar carry and twist it; crates and balls bounce off it, and a double click on its title bar lays it down again, where the window then moves on the board. Going back to 2D lays every tablet down first. Tracked hands come in the same way: given each frame's hand joints, a fingertip presses what it touches in 3D, a pinch holds a crate or a ball or presses like a finger (two pinching hands are two fingers), and the open hand pushes things; [docs/hands.md](docs/hands.md) is the contract a tracker builds on. **Look with your head** turns the screen into a window onto the room: the front camera finds your eyes (MediaPipe's face landmarker; an iris is about 11.7 mm across in nearly everyone, so its size in the image says how far away you are), and the camera moves to where your eye is with its view skewed through the screen's edges, so moving your head looks around a standing tablet and leaning in looks down at the table, while the point the navigation turns around stays put. Each crate wears a drawing of its number and its count of hard knocks, and `Objects` pick a thing up by pulling its body toward the pointer each frame, so it's thrown with the speed it had when let go. For a canvas over a camera image placed with a CSS 3D transform, none of this is needed: the browser composites it, and its pointer positions come through the transform.

```ts
import { Components, EventRouter } from "canvas-ir";
import { Objects, Surface, World } from "@canvas-ir/three";

const world = new World({
  root: scene3d,
  camera,
  size: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }),
});
const router = new EventRouter(world);
const panel = world.add(
  new Surface({ version: 1, ops: [] }, { mesh: panelMesh, width: 480, height: 300 }),
);
const ui = new Components(panel.scene, router, { onChange: () => panel.invalidate() });
ui.mount({
  id: "spin",
  state: {},
  draw: (ctx, _s, hover) => {
    /* a button */
  },
  on: { click: () => (spinning = !spinning) },
});
router.on("cube", "click", () => select("cube")); // a mesh, by name
router.on("*", "click", (e) => log(e.path)); // both: ["spin/o1", "spin", "panel", "stand"] or ["cube"]
const objects = new Objects(router); // 3D components: state, pointer state, draw and handlers
objects.mount({
  object: ball,
  state: { picked: false },
  cursor: "grab",
  draw: (o, s, ui) =>
    ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.set(
      ui.hovered || s.picked ? 0x334155 : 0,
    ),
  on: { click: (_e, h) => h.setState({ picked: true }), drag: (e) => slideOnFloor(e) },
});
canvas.addEventListener("pointerdown", (e) => router.pointerDown({ x: e.offsetX, y: e.offsetY }));
// ...each frame: router.refreshHover(), world.draw(), renderer.render(scene3d, camera)
```

The playground's **Drawings in 3D** page is the demo: three shapes and a panel of buttons, a slider and color swatches drawn with CanvasIR, a cube with a drawing on every face that counts its clicks, and the whole playground on a big screen. That one is the playground's own page running in a frame behind the 3D canvas: its canvases are copied into the screen's texture whenever it draws, and pointer and wheel input over the screen goes to its board at the point under the ray (`world.pointOn`), so it zooms, pans and opens its features there; a `Focus` on the screen asks the page to draw only the part in view, at the detail the view needs (`canvasIrCapture`), so its text is sharp from a hand's breadth away; a press on it gives it the keyboard, and a press elsewhere takes it back for walking with WASD, rising with E or Space and sinking with Q or C. On a touch screen a drag looks around, a pinch walks, two fingers slide sideways and rise, and a pinch on the big screen zooms the playground. The stands and shapes are `Objects`: they light up under the pointer, a click selects one, dragging a stand's legs or back turns it sideways and tilts its board up and down on a hinge, and dragging a shape slides it over the floor (with Shift, turns it). With something selected, dragging empty space orbits it and the wheel moves toward it; Escape lets go. A double click flies in front of an object, square to a board and fitted to the view, and a click on the floor walks there. On a touch screen two thumbsticks float through the room, the left one in the direction you look, up and down included, the right one looking around; a tap on the floor walks, a double tap flies to an object, and with a shape selected a two-finger twist turns it while a slide orbits it. Its HTML and WebGL embeds are DOM elements, so they don't show on the screen.

## Rendering

`Renderer` keeps a canvas in step with a scene. It listens to the scene's changes, and each `render()` redraws only where ops were and are now, shadows and filters included, replaying just the ops there, found through the scene's index. Ops out of view are never replayed.

```ts
const renderer = new Renderer(scene, canvas.getContext("2d")!, {
  images: (src) => images.get(src),
  background: "#fff",
});
renderer.setView(deviceMatrix, canvas.width, canvas.height);
scene.transform("g1", { a: 1, b: 0, c: 0, d: 1, e: 5, f: 0 });
renderer.render(); // { mode: "partial", ops: 12, rects: [...] }

renderer.lift(["g1"]); // while dragging g1: cache what is below and above it
renderer.drop();
```

- Damaged areas are redrawn on a scratch canvas the size of the target and copied over, rather than replayed under a clip: Chromium rasterizes a path differently under a clip, so this keeps every pixel away from an edge what a full replay paints.
- `lift(ids)` caches everything below and above the lifted ops as two layers, so a drag frame draws a bitmap, the lifted ops and another bitmap, in the damaged area only. Layers aren't used when something above isn't composited `source-over`.
- A pan by whole pixels moves the canvas's pixels and redraws the uncovered strips. Any other view change redraws everything.
- `copy`, `destination-in` and the other composite operations that clear outside their shape, and filters it can't bound, make a change redraw everything.
- What is too small to see is simplified by default: text under 3 device pixels becomes a bar, ops under half a pixel are skipped, and images shown at under half size are drawn from halved copies. `lod: false` draws everything as a full replay does; `lod: { textBelow, skipBelow, images }` tunes it.

The scene's index is a hierarchical grid: each op sits at the level where its box covers at most 2 x 2 cells, so specks and huge shapes alike are found quickly at any zoom, and moving one is constant time. Groups keep their ops indexed, so moving or removing a group touches only its own ops.

## Tools and demos

- **Where each op came from:** `new RecordingContext({ captureSource: true })` keeps the stack line of the call that drew each op; `getSources()` maps op ids to lines such as `drawBadge (app.js:12:7)`. The playground's Devtools panel lists ops with them, shows an op's state and steps through the drawing.
- **Morph:** `morph(from, to).at(t)` blends two drawings, pairing ops by id or, with `keyByMeta("name")`, by a name on their groups. Transforms turn rather than squash, colors blend in OKLab, paths become matching cubics, and what has no partner fades.

```ts
const m = morph(day, night, { key: keyByMeta("name") });
scene.replaceGroup("scene", m.at(0.4));
```

- **Live transforms:** `scene.setTransform(id, matrix)` places a group (or op) where it is drawn, relative to how it was drawn. Setting it again replaces it, so a body moved by physics sixty times a second is never recorded again and never drifts. Nested live transforms compose, and ops redrawn into a moving group, by a component or `replaceGroup`, are drawn in its moving space.
- **Timeline:** Flash's time model. A `Clip` is drawn keyframes and the morph between each pair (a shape tween), looping or held; `motionAt` keyframes a transform (a motion tween). A `Timeline` runs tracks, each a group with a clip, a motion or a nested timeline on its own clock, and a `Player` plays it with `play`, `stop`, `gotoAndPlay(label)` and scripts on frames.

```ts
const pedal = new Clip(
  crankAngles.map((crank, i) => ({
    at: i / 8,
    drawing: () => drawing("rider", (ctx) => drawRider(ctx, crank)),
  })),
  { loop: true },
);
const timeline = new Timeline(
  [
    {
      target: "bike",
      motion: [
        { at: 0, transform: pose({ x: 0 }) },
        { at: 4, transform: pose({ x: 800 }) },
      ],
    },
    { target: "rider", parent: "bike", clip: pedal, speed: 2 },
  ],
  { labels: { finish: 4 } },
);
new Player(timeline, scene).play();
```

- **Physics:** `@canvas-ir/physics` runs [planck.js](https://github.com/piqnt/planck.js), a port of Box2D, over a scene. `physics.add(id, { collider })` makes a group a body, with its collider read off what was drawn: its box, a circle, the convex hull of what was painted, or for ground of any shape the painted outline itself. `step(seconds)` advances in fixed steps and moves awake bodies by live transforms; `grab`, `drag` and `release` pull a body on a spring; `attach` binds a body built directly with planck (the game's bicycle frame on wheel joints).

```ts
const physics = new Physics(scene, { gravity: { x: 0, y: 980 } });
physics.add("ground", { collider: "outline" });
physics.add("crate");
requestAnimationFrame(function frame(now) {
  physics.step(1 / 60);
  renderer.render();
  requestAnimationFrame(frame);
});
```

- **Embeds:** `ctx.embed(x, y, w, h, { type: "video" })` reserves a place in drawing order for an HTML element. On a canvas it cuts a hole; `EmbedLayer` puts your element beneath the canvas in that hole, so shapes drawn later cover it and earlier ones don't, and lets the pointer through to it.

```ts
const layer = new EmbedLayer(scene, container, canvas, { create: (op) => makeElement(op.content) });
layer.setView(view); // world to CSS pixels
router.on("*", "enter", (e) => e.op?.kind === "embed" && layer.passThrough(e.op.id));
```

- **Accessibility:** give groups `role` and `label` meta (`{ role: "button", label: "Save" }`, or `{ role: "slider", value, min, max }`). `accessibilityTree(scene)` reads them with the text drawn; `AccessibilityLayer` mirrors the tree as DOM over the canvas for screen readers and the keyboard, and `router.focusOn(id)` sends keys to what Tab reached.
- **Charts:** D3 and Chart.js draw into the recorder unchanged (see `packages/playground/src/charts.ts`); every bar and point is an object you can hover and select.

## Images

`traceImageOutline(imageData, { threshold, tolerance, minArea })` traces where an image is opaque into rings in its pixel space: pixel edges, simplified to within `tolerance`. Give it to the recording context through `describeImage`, and hit tests, closest points, snapping and text layout use the silhouette instead of the box. `traceImageSource(image, width, height)` does the reading through an `OffscreenCanvas`.

```ts
const recorder = new RecordingContext({
  describeImage: (img) => ({
    src: srcOf(img),
    width: 180,
    height: 140,
    outline: traceImageSource(img, 180, 140),
  }),
});
```

`@canvas-ir/vectorize` is an experiment for flat art and UI screenshots: `vectorize(imageData)` picks a small palette (folding anti-aliased blends of two palette colors into them), traces each color's pixels, and returns a document of fills, largest first, so smaller regions sit on top and larger ones need no holes for them. `curves: true` fits cubic Béziers to the outlines instead of polygons, keeping sharp corners. The pixel run reports how close the replay comes to each source, in both modes; it isn't gated.

For paint-by-number style work it takes a fixed palette and gives back its index map. `palette: [{ id, color }]` assigns every opaque pixel to the nearest color by OKLab distance, adds none and keeps the ids and order (`colors` lists each with its pixel count, unused ones too); `indices` is each pixel's index into `colors`, -1 for transparent, and is what the fills trace. `layout: "regions"` draws each 4-connected area as its own fill, holes kept, with `{ region, color, colorId, pixels }` meta and the `regions` map; `minArea` there folds smaller areas into the neighbour they share the longest border with, in `indices` too. For photos and gradients, `quantize: "kmeans"` clusters `maxColors` colors in OKLab instead of taking the most common ones, and `smooth: radius` runs a Gaussian mode filter over the index map (each pixel takes the color most of its surroundings took), so grain doesn't speckle every region and shading bands come out as smooth shapes. The playground's Paint by numbers demo shows both: a painting matched to a fixed palette, and "Paint my image…" for a picture of your own.

## Regions

`labelRegions(width, height, values, { connectivity: 4 | 8, empty })` splits a labeled image (palette indices, say) into connected regions: a label per pixel, and per region its value, area, bounds and neighbours with the length of each shared border, ids in scan order so the same values give the same ids. `traceRegion(map, id)` traces one region within its bounds, holes included; `traceMask(width, height, inside, { bounds })` does the same for any mask, visiting only the box. `traceBorders(map, { tolerance, curves, cornerAngle })` traces all regions at once: each border between two regions is found, simplified or fitted with curves once and walked forwards by one and backwards by the other, so filling every region (`traceRegionPath(ctx, outlines, id)`, or `regionRings` for points) leaves no gap and no overlap. Junctions and the image's frame stay on the pixel lattice, and a border that would cross another, or turn a region inside out at a junction, goes back to the exact pixel edges. With `tolerance` below 0.5 every pixel's center also stays in its own region; 0 keeps every border exact.

Three options, all off by default, clean up what tracing a photo leaves behind. `detourSize` shortcuts hairpins, where a border pokes out and comes straight back through a neck at most that wide and within four times that size, before fitting; long thin parts such as strands of hair stay. `microLoopSize` removes loops of at most that size that curve fitting tied into a border, keeping the curve's tangents where it joins back up (`removeMicroLoops(pieces, size, closed)` does this to any curve; `simplifyDetours(points, size, closed)` does the hairpins to any polyline). `localFallback` (with `curves`) makes a border that would cross a neighbour smooth less only near where it crosses, so a tight junction doesn't flatten a wave further along the same border. Both sides still share each border, the crossing checks still run, and labels and region ids don't change; a hairpin cut can move an outline further than `tolerance`, so hit-test the paths to find what is painted where.

## Curves

`simplifyPolyline(points, tolerance, closed)` drops points a line stays within `tolerance` of. `smoothPolyline(points, closed)` turns a polyline into cubic pieces through every point (centripetal Catmull–Rom). `fitCurve(points, tolerance, { closed, cornerAngle, cornerWindow })` fits as few cubics as stay within `tolerance`, keeping turns sharper than `cornerAngle` as corners; a `cornerWindow` of a few points measures turns over a span, so a traced pixel staircase reads as a curve and a box keeps its corners. `traceCurve(ctx, pieces, closed)` draws the pieces, straight ones as `lineTo`. For freehand strokes: `traceCurve(ctx, fitCurve(simplifyPolyline(points, 0.5, false), 1), false)`.

## Text layout

`@canvas-ir/text` lays out rich text with [Pretext](https://github.com/chenglou/pretext), so lines break where a browser would break them, and draws it as `fillText` calls into any context, a `RecordingContext` included.

```ts
import { drawTextLayout, layoutText } from "@canvas-ir/text";
import { pathRings } from "canvas-ir";

const layout = layoutText(
  {
    blocks: [
      { type: "heading", level: 2, content: ["Release notes"] },
      {
        type: "paragraph",
        content: [
          "Text can be ",
          { text: "bold", bold: true },
          " or ",
          { text: "code", code: true },
          ".",
        ],
      },
      { type: "list", items: [[{ type: "paragraph", content: ["Lists nest and number."] }]] },
    ],
  },
  {
    container: { x: 0, y: 0, width: 320 }, // or { rings: pathRings(path) } for any shape
    obstacles: [{ rings: pathRings(imagePath) }], // text flows around these
    theme: { fontFamily: '"Inter", sans-serif', fontSize: 16 },
  },
);
drawTextLayout(ctx, layout); // one fillText per run; layout.lines has every line's box and baseline
```

The layout records the Pretext version, the line-breaking engine and every font it measured in `layout.fingerprint`, so a host can tell when a stored layout came from another environment.

Runs can be `underline`, `strikethrough` or `overline`; the lines are filled rects placed where Chromium's DOM places `text-decoration` (`decorationMetrics`), within a pixel. A run with an `href` or a `data` object is drawn in a group of its own, one per line it spans, with `{ type: "text-run", paragraph, run, href, data }` as meta, so a hit names the link. Links take the theme's `linkColor` and are underlined unless `linkUnderline` is off.

```ts
import { LiveText, caretRect, positionAtPoint, selectionRects } from "@canvas-ir/text";

// Text bound to the scene: obstacles are read from it, and update() swaps the block's group.
const live = new LiveText(scene, {
  id: "caption",
  text,
  container,
  obstacles: ["photo"],
  obstacleMargin: 8,
});
live.update();
if (live.dependsOn(movedId)) live.update();

const p = positionAtPoint(live.layout!, point); // { paragraph, run, offset, line }, at a grapheme boundary
caretRect(live.layout!, p!); // { x, top, height, line }
selectionRects(live.layout!, p!, other); // one rect per line, bidi-aware
```

## How the IR stores drawing

- Each op (`fill`, `stroke`, `clear`, `image`, `text`) keeps the transform, drawing state and clip in effect when it was painted. A clip is stored on each op it applies to as a list of paths, so every op stands alone.
- Paints are plain data: a color string, or a gradient or pattern with its stops, geometry and transform as they were when the op was drawn.
- Images are references (`src`, width, height); `describeImage` decides what a reference is, and replay resolves it with `images`. Text keeps its string, font state and the measurement taken when it was drawn; measurement can be injected with `measureText`.
- Path coordinates are stored as the caller passed them. Each subpath start and segment points at the matrix that was current when it was added, so a path built across transform changes stays exact, and `arc`/`ellipse` stay true curves under any transform.
- `arc` and `ellipse` are kept as separate segment kinds, and a path an `arc` or `ellipse` began records that it had no `moveTo`, because browsers rasterize those cases differently.
- Calls follow the Canvas 2D spec: `lineTo` with no subpath acts as `moveTo`, `arc` adds a line to its start point, `closePath` starts a new subpath at the old start, and calls with `NaN` or `Infinity` are ignored.

## How geometry works

- `Scene` derives a shape per op on first use and caches it: the path flattened in world space for fills, and for strokes a union of convex pieces (a quad per segment, plus joins and caps) built in the stroke's own space, so width, dashes and joins stay right under non-uniform scale and skew.
- Bounds are exact: curve and arc extrema are solved analytically. Hit tests and rect queries are exact for lines and within the flattening tolerance (default 0.1 world units) for curves.
- A hierarchical grid narrows each query to nearby ops, at any object size. Moving or replacing an op recomputes only that op.
- A `clearRect` hides whatever it covers from hit tests. Ops that paint nothing visible (`globalAlpha` 0, or a fully transparent color or gradient) are skipped unless asked for, so a click goes through them to what's underneath.
- Snapping ranks candidates by kind (vertex, intersection, center, midpoint, extreme, baseline, bounds, then the nearest point on an outline), and the nearest within a kind. Anchors come from the recorded segments, so arc centers and curve extremes are exact; intersections are exact for straight edges and within the tolerance for curves.
- `offsetRings` grows an outline with round corners, and `outlineBand` is the strip along it. Text layout uses them for `obstacleMargin` and `padding`.
- A point must be inside every clip path of an op to hit it. Images hit-test as the part of their destination the source covers, or, when their `ImageRef` carries an `outline`, as that silhouette within it; text hit-tests as its ink box from the recorded measurement.

## Develop

```sh
bun run bootstrap:codec
bun install --frozen-lockfile
bun test
bun run typecheck
bun run bench
bun run test:pixel   # needs Chromium; set CHROMIUM_PATH if Playwright can't find one
```

`packages/core` is the library, `packages/text` the text layout layer on top of it, `packages/physics` the physics layer, `packages/vectorize` the vectorizer experiment, `packages/pixel` holds the browser checks, and `packages/playground` is a demo app that depends on both libraries. After changing a text fixture, run `bun run --cwd packages/pixel capture-text` to capture its measurements and layout from Chromium for the Bun tests. Tooling depends on the libraries, never the reverse. `SVG_DEBUG=<drawing name>` on the pixel run writes that drawing's SVG export and both renderings to `SVG_DEBUG_DIR`.
