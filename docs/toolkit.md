# Toolkit

`@canvas-ir/toolkit` (`packages/toolkit`) holds the editor and interaction mechanisms that apps built on CanvasIR were each writing for themselves, taken out of the playground so the next app starts from them. The [Toolkit issue](https://github.com/AnimaticML/canvas-ir/issues/7) records the completed extraction. This page records:

- the comparison of the playground with Harmonica;
- what the toolkit holds, and its host contract;
- how a music editor could use it;
- what stays in the playground, and what to take out next.

The toolkit decides what the pointers did, how the view moves and when to draw. The app decides what that means, keeps its document and history, and draws its own content. The toolkit has no document model, undo stack or collaboration.

## Shared editor mechanisms

These were checked against Playground at `a174b16` and Harmonica at [`5bad403`](https://github.com/alexandr-panchenko/harmonica/tree/5bad4032ef2577edfd63c1dcb3b93b0a2286ee1b).

| Mechanism                                                | Playground                                                                                                                               | Harmonica (`canvas-workbench/InfiniteCanvasBoard.tsx`)                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **View: pan, zoom about a point, limits**                | `main.ts`: a `view` matrix; wheel zoom by `exp(-dy·0.0015)` about the pointer; pan in `dragstart`/`drag`; `setView` callers fly and fit. | A `camera` `{x, y, zoom}` in React state; `toWorld()`; wheel steps ×1.1/×0.9, limited to 0.45–2.4, **about the origin, not the pointer**; pan from a drag. Every camera change rebuilds the whole scene, renderer, router and accessibility layer, because `camera` is in the effect's dependencies. |
| **Pointers to gestures: tap vs drag, pinch, cancel**     | The router's drag threshold (3 px). No pinch.                                                                                            | `dragState` kinds: note, card, pan. No pinch, no cancel handling.                                                                                                                                                                                                                                    |
| **Wheel units**                                          | Lines ×33, pages ×height.                                                                                                                | Sign only.                                                                                                                                                                                                                                                                                           |
| **Canvas host: device pixels, frame scheduling, resize** | `draw()` sizes three canvases to the device ratio, coalesces frames, and draws a part for the 3D host's capture.                         | Sized once per effect, at the device ratio, from the container.                                                                                                                                                                                                                                      |
| **Actions by id, shared with the accessibility mirror**  | `AccessibilityLayer.onActivate` presses the control as a click would.                                                                    | `AccessibilityLayer` with no activation.                                                                                                                                                                                                                                                             |
| **Card frames and dragging**                             | `ui/cards.ts` (`CardLayer`), `ui/window.ts` (`windowFrame`).                                                                             | Frame and title bar drawn per card. A title-bar drag calls `collabDoc.moveBoardCard()` on every move.                                                                                                                                                                                                |
| **Connectors**                                           | `connectors.ts`: `edgePoint`, `route`, `drawArrow`, with ends that hold on to what they join.                                            | `drawConnectorArrow()`: from the dominant axis's edge, a quadratic curve, a dashed line and a label.                                                                                                                                                                                                 |
| **Drawing tools**                                        | `tools.ts` with `ToolHost`: preview, snapping, commit.                                                                                   | None.                                                                                                                                                                                                                                                                                                |

## What the toolkit holds

It came out in four steps:

1. The view and input mechanisms, came first.
2. The playground's reusable board UI came out whole: cards, window parts, connectors, drawing tools and controls, which only it had built in full.
3. The board itself, which wires them together, came out of the playground's `main.ts`.
4. Its toolbar and inspector came out of `ui/chrome.ts`, as panels any board can have.

### View, gestures, canvas host and actions

- **`Viewport`** is a uniform zoom and a translation, with `matrix` for a router or the accessibility layer and `device(ratio)` for a renderer. It has `toWorld`/`toScreen`, `panBy`, `zoomAt(factor, anchor)`, `zoomTo`, `fit`, `setMatrix` for hosts that keep a matrix, and `onChange`. Zoom limits and a `clamp(view)` are applied on every change, which covers host-specific bounds, zoom limits and centering at the least zoom. It is pure, with no DOM.
- **`wheelPixels(event, pageHeight)`** normalizes wheel deltas to CSS pixels. **`WheelGesture`** chooses pan or zoom on the first event after 100 ms of idle time or a Ctrl modifier change. Unmodified vertical motion smaller than 50 pixels switches the burst to pan. Unknown input pans. Learned vertical notch multiples and Ctrl+wheel zoom through **`wheelZoom(dy)`**.
- **`Gestures`** takes pointer down, move, up and cancel by id and reports `press`, `hover`, `dragStart`/`drag`/`dragEnd` (with `delta` and `total`), `tap`, `pinchStart`/`pinch`/`pinchEnd` (with `scale`, `center`, `pan`, and the fingers' `angle` and `twist`, the turn since the last event, taken the short way round with `wrapAngle`) and `cancel`. It enforces the rules each app wrote by hand:
  - a slop before a drag (6 px by default);
  - a second finger cancels the press and starts a pinch;
  - the finger left after a pinch does nothing until all are up;
  - a cancelled pointer never taps.

  It is pure, so tests feed it points.

- **`bindGestures(element, gestures, { wheel, leave, raw })`** feeds an element's pointer and wheel events to it in the element's CSS pixels, with pointer capture.
- **`mountCanvas(canvas, { draw, maxPixelRatio, measure })`** keeps a canvas at its laid-out size in device pixels and draws at most once a frame (`schedule`, `flush`, `dispose`). It also redraws on resize.
- **`Actions`** keeps what a board's controls do by id. A tap's hit path, Enter on the mirror and an agent's call all run the same function, and `list()` says what can be done.

### Cards, windows, connectors, tools and controls

These moved from the playground unchanged in behavior, and the playground imports them from the toolkit.

- **`CardLayer` and `Card`** (`cards.ts`): titled cards of widgets in a scene of their own over the board, drawn with the board's view, so they pan and zoom with it but stay out of its drawing and exports. Each card has:
  - a frame that drags it;
  - content that scrolls with the wheel, clipped;
  - its own router and accessibility mirror.

  New with the move:
  - `CardOptions.onMove(x, y)` is called once when a drag of the frame ends, so a host that keeps card positions in its document commits them there.
  - `card.moveTo(x, y)` and `card.position` let the host put a card back on undo.
  - `CardLayer` is a `PointerLayer`, so `bindGestures(canvas, gestures, { above: layer })` sends presses and hovers over a card to the cards and the rest to the board's gestures. The playground's `main.ts` still routes them by hand.

- **Window parts** (`window.ts`):
  - the close button (`closeBox`, `drawClose`, `inBox`, `TITLE_LEFT`), which every demo window shares;
  - `windowFrame()`, a title bar and border around content drawn straight on the board.
- **Connectors** (`connectors.ts`): arrows whose ends hold on to what they join, by a key the host resolves to a box, or stay loose.
  - `route()` places each end on its box's edge, facing along the bow.
  - `drawArrow()` and `drawRing()` draw them with a repeatable hand-drawn wobble, or, with `style: { look: "clean" }`, as an even thin line for diagrams.
  - A connector's `style` also picks its path (a bowed curve, straight, or right angles with rounded corners that leave the sides facing each other), its width and dashes, what it ends in at each end (open, filled, a dot or nothing), and its word as a label: beside the bow by hand, on the line over a pill when clean. `arrowPath()` gives the path, where the label goes and the angle at each end, for a host drawing its own.
  - A board's `connectorStyle` option sets how the arrows its arrow tool draws look.
  - `toMeta()` and `fromMeta()` keep a connector in its group's meta, so it is saved like any drawing.

  What the keys mean, and when to draw again, is the host's.

- **Drawing tools** (`tools.ts`): pen, rectangle, ellipse, text and arrow, behind a `ToolHost`. The host says:
  - how to snap;
  - what a key at a point is, and its box;
  - how to commit a recorded group, and how to connect two ends.

  The tools draw previews and record the new drawing.

- **Controls** (`controls.ts`): button, toggle, slider, swatches, text box and field, section headings, the palette, and the text sink (one hidden textarea that takes typing for every text field). They mount on a `Surface`, which a card is.
- **Desktop and windows** (`desktop.ts`):
  - `Desktop` keeps icons on the cards' layer, so they zoom with the board but stay out of its drawing. Pressing one opens its window, or closes it when it is open, and a dot under its name shows it open, as a dock does; one without a window is an action. Dragged, an icon moves and the host is told where it was let go (`onMoved`), and `moved` puts it back there next time. `onToggle` lets the host place a window it just opened and fly to it. What an icon shows inside its tile (`draw`, `tint`) and what opening it does (`show`, `hide`) are the host's.
  - `Windows` puts a `windowFrame` around what a window holds on the board, moves the frame and all it holds as one (`moveBy`, telling the host what moved so arrows follow), widens a selection to whole windows (`with`), and lists the frames on the board.
- **Playback** (`playback.ts`): `Playback` is a clock for replaying a take, an animation or a recording. It plays and pauses, loops or stops at the end, starts again when played from the end, steps frame by frame (`load(duration, frameTimes)`), and can `follow` another clock, such as a video's, while it plays. `scrubber` and `playButton` are its controls, drawn by the host: a press or drag seeks, the arrows step a frame, Page Up and Down move a second, Home and End go to the ends, and Space plays. The motion lab's timeline and the motion bench's replay both run on it.
- **Images** (`images.ts`): an `ImageRegistry` keeps images by key, the two maps every app with images wrote by hand.
  - `describe` is the recorder's `describeImage`: an image a drawing passes to `drawImage` is recorded by its key (or its `src`, or a new key), with its opaque outline traced so hit tests, snapping and text wrap follow it.
  - `resolve` is the renderer's and replay's `images`: the key back to something `drawImage` takes.
  - `load(key, url)` loads once however many drawings ask, and a failed load can be tried again; `onChange` says when an image arrives, to draw again; `draw(ctx, key, ...)` draws one by key, or starts its load.

  The playground and the board example use it.

- **Behaviours** (`behaviours.ts`): what a control does, apart from its look, for an app that draws its own.
  - `pressable` clicks on a press released on it, or on Enter or Space.
  - `checkable` flips on or off, as a checkbox or a switch.
  - `ranged` holds a value in a range: a press sets it, a drag moves it (or, `relative`, turns it by how far the drag went, as a knob), the arrows step it, Page Up and Down move it further, and Home and End go to the ends. `valueAt` says what value a point means, along a track, round a knob or up a fader.

  Each names itself to the accessibility mirror (button, checkbox or switch, slider) the way the stock controls do. The stock button, toggle and slider are these with the toolkit's look, and each takes a `draw` to replace that look and keep the behaviour.

### The board

`Board` (`board.ts`) is a scene on a canvas with everything that makes it a board. The host gives it a stage with three canvases (the board, its cards and an overlay), and optionally a `CardLayer`, recorder and renderer options, and snap settings. The board then:

- picks what is clicked (the outermost group, or the op itself with Alt) and outlines the hovered and selected things;
- drags the selection, snapping its anchors to what is near (Ctrl turns it off), and lassoes with Shift;
- pans on empty board, pans or zooms with a wheel burst where nothing scrolls (through `WheelGesture`), and pinches with two fingers;
- draws with the tools (V, P, R, O, T, A), and keeps connectors on what they hold, drawn again when it moves;
- deletes the selection with Delete;
- routes pointers and keys between its cards and the board, and keeps the accessibility mirror in step;
- draws once a frame, or only a part of the page for a host showing it in 3D (`part`);
- flies the view (`flyTo`, `reveal`, `home`);
- gives its drawings as documents (`documents`, `documentOf`) and loads them again (`load`), for a host's undo or save.

What is on it, and what a change means, stays the host's, through `BoardHooks`:

- `changed` says a drag ended, a drawing or arrow was added, or things were deleted, for the host to commit;
- `grab` lets the host drag something itself (a simulated body);
- `expand` and `moved` say what moves with a thing;
- `keyAt` and `boxOf` say what an arrow's end holds;
- `bound`, `beforeDraw`, `paint`, `overlay` and `viewChanged` let content with its own handlers and drawing take part;
- `tooltip` gives text to show beside the pointer.

The playground's `main.ts` is now a host of a `Board`. It went from 1,799 lines to 1,184, keeping only its content: the demos, the collage, the saved layout, its keys for connector ends, and the 3D hosts.

### Toolbars and inspectors

- **`Panel`** (`panel.ts`) is a card of controls described as a list of items, laid out down the card. The items are headings, rows of buttons that wrap, full-width buttons, swatches, sliders, toggles, text boxes and fields, and custom components. Each control reads its value through a function. `refresh()` sets what changed, and `rebuild()` builds the panel again when its list of items changes.
- **Board controls** (`inspector.ts`) are panel items for a board:
  - `toolItems` gives the tool buttons, with the current tool shown as on;
  - `actionItems` gives the host's buttons;
  - `styleItems` sets the fill, stroke and width the tools draw with;
  - `snapItems` sets a `SnapControls` object, which `snapSettings()` turns into what the board reads;
  - `selectionItems`, `renderItems`, `mirrorItems` and `logItems` show the selection, the last redraw, the accessibility tree and a log.
- **`BoardFeed`** keeps that text from what the board does, through `board.on(...)` (the board's events: selected, drawn, mirror, log, tool and changed). It refreshes every panel attached to it.
- **`boardPanels(board, layer, options)`** puts a toolbar and an inspector made of these on a board as they come. A host that wants its own sections, as the playground does, builds its panels from the same items.

### The host contract

| The toolkit                                                               | The host                                                                                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Says a press, drag, tap or pinch happened, in screen pixels.              | Hit tests (with `viewport.toWorld` and its `Scene`) to decide what was pressed, and what a drag of it means.                               |
| Moves the view, within the limits and clamp it was given.                 | Owns the drawing. It redraws on `viewport.onChange` by setting views only, without re-recording.                                           |
| Calls `cancel` when a press is abandoned.                                 | Puts back any preview, and commits nothing.                                                                                                |
| Calls `dragEnd` once.                                                     | Decides whether a drag commits once at the end (the example) or as it goes (Harmonica's Codec moves), and records that in its own history. |
| Runs an action by id.                                                     | Registers the actions, and what they change in its document.                                                                               |
| A card's widget calls back; a card's frame ends a drag (`onMove`).        | Commits what the widget means, or the card's new place, and calls `moveTo` to put a card back.                                             |
| A connector asks for the box of a key.                                    | Says what the key is and where it is, and records connectors in its drawing.                                                               |
| A tool records a drawing and asks the host to commit it.                  | Puts it in its scene and its history.                                                                                                      |
| The board reports a change (`changed`): moved, drawn, connected, removed. | Commits it: reads `board.documents()` into its document and history, or saves the layout. On undo, `board.load(...)` puts a document back. |

### What the host passes in, and taking it off the page

Two things the toolkit used to find on the page, a host can now give it:

- **Text input** (`TextInput`): where typing goes while a field or the text tool is being edited. The default is one shared hidden textarea (`textSink()`); a host passes its own `new TextSink(parent)` to the `CardLayer` and the `Board` (the board takes the cards' when it has none), or anything with `take`, `release` and `active`, such as an input of its own framework.
- **Theme** (`Theme`): the cards' colors and the board's outlines. The default `systemTheme()` follows the browser's color scheme and honors `data-theme="light"` or `data-theme="dark"` on the root. A host can override its resolved roles with `--bg`, `--panel`, `--text`, `--muted`, `--border`, `--accent`, `--accent-fill`, `--hover` and `--hover-fill`. Pass the same `Theme` to the board and its card layer. Cards and outlines repaint on theme changes using the current widget state and view. Custom widgets read `surface.colors` in their draw callback. Pass a custom `Theme` to publish your own changes, or `fixedTheme({...})` to keep explicit colors across system switches.
- **Color pairs** (`colorPairs` from `@canvas-ir/toolkit/theme` or the root export) expose the 16 hue families in both schemes. For example, `colorPairs.dark.teal` has `fg` and `bg`. Hosts map families to their own roles. `defaultPalette(scheme)` returns Toolkit's role mapping. `bindTheme(root, theme)` mirrors these resolved roles into `--toolkit-*` variables for DOM chrome and returns a cleanup function. See the [reference color pairs](color-pairs.md).

Each part takes off the page what it put there:

- `board.dispose()` removes its listeners on the canvas and the keys, its resize observer, its pending frame and flight, its mirror and its renderer.
- `cards.dispose()` does the same for the cards' layer, and `cards.removeCard(card)` or `panel.dispose()` takes one card off.
- `feed.detach(panel)` stops a `BoardFeed` refreshing a panel.

What the host gave (the cards to the board, the text input to both) it disposes itself.

### Importing a part, and React

Each module is its own entry, so an app can import only what it uses and its bundle leaves the rest out: `@canvas-ir/toolkit/playback`, `/gestures`, `/viewport`, `/images`, `/desktop`, `/connectors`, `/controls` and so on, one per file in `src`. `@canvas-ir/toolkit` still gives all of them but React.

`@canvas-ir/toolkit/react` is the one part that needs React (an optional peer dependency, 18 or later):

- `useBoard({ board, layer, setup })` makes a `Board` with a `CardLayer` over it when its stage mounts, runs `setup(board, layer)` (whose return runs before disposing), and disposes both on unmount, so a view that comes and goes leaves nothing listening. Unless the app gives a text input, the board gets one inside its own stage, which goes with it. It returns the refs, and the board and layer once mounted.
- `<BoardStage refs={refs} style={...} />` is the markup it needs: a stage with the board's canvas, the cards' and the overlay stacked.

### Text that fits its box

`fitText(ctx, text, {width, height, font, weight, min, max, lineHeight, wrap})` finds the largest size at which text, wrapped to the box's width, fits the box, and gives its lines, font and line height, with `fits` false when even the smallest size overflows. `fillFitted(ctx, text, {x, y, width, height, align, ...options})` draws it centred in the box (or from its top left), for a sticky note, a shape's label or a title that grows and shrinks with its box.

### In the playground

The playground imports the cards, window parts, connectors, tools and controls from the toolkit. Its board in `main.ts` keeps its view in a `Viewport`:

- wheel bursts pan or zoom through `WheelGesture`, with zoom anchored at the pointer;
- a drag on empty board pans with `panBy`;
- the matrix arithmetic it replaces is gone.

The board also gained two-finger pinch, through `Gestures` fed beside its router. A second finger cancels whatever the first began (a tool's stroke, a router drag), and the remaining finger does nothing until both are up. Clicks, drags, tools and the cards are routed as before.

The 3D pages feed `Gestures` the same way, in place of the finger maps each kept: in the room (`space.ts`) a pinch walks forward and back, a slide moves sideways, and with a shape selected a twist turns it; on the Babylon table a twist turns the view, a pinch comes closer, a slide moves along the table, and on a held tablet a twist turns the tablet.

### The examples

`packages/toolkit/example` is a separate page with its own state that imports only the public `canvas-ir` and `@canvas-ir/toolkit` exports. It has:

- cards with title bars to drag;
- a button on each, pressed by pointer or by Enter on the mirror;
- connectors between the cards that follow them as they move;
- a controls card over the board, whose button adds a card and whose slider bends every connector, dragged by its frame; beside them a knob and a round button that the page draws itself on the toolkit's behaviours;
- pan, wheel zoom and pinch;
- Escape and a second finger to cancel a drag;
- undo of its own, which also puts the controls card back.

Its document is a plain object with a history. A drag previews as it goes and commits once, and a slider's run of changes is one step.

`packages/toolkit/example/board.html` is a `Board` with a document of its own: shapes joined by arrows (one hand-drawn, one clean, dashed and in right angles with a label), the toolkit's toolbar and inspector (`boardPanels`, with Undo among its actions), and an undo history of the board's documents. Every change the board reports is one step, and undo loads the last document back, arrows and all. A picture loaded by URL through an `ImageRegistry` is drawn on it by its key. It passes in its own text input and follows the system theme. Open `board.html?fixed-theme` to exercise an explicit host palette. Its `dispose` takes the board, the cards and the text input off the page.

`packages/toolkit/example/react.html` is a React app with a board from `useBoard`, which a button closes and opens again.

- Run them with `bun run --cwd packages/toolkit example`. The browser check switches the scheme on each open example and checks the resolved paints.
- On the [public Playground](https://animaticml.github.io/canvas-ir/) and [spatial desk](https://animaticml.github.io/canvas-ir/?desk), switch the browser or OS theme with the board open. Controls, work cards and selection outlines follow the scheme. The drawing area keeps a light surface for authored ink. Saved drawing colors and board positions come from the document.
- `bun run --cwd packages/toolkit check` builds them, opens them in Chromium and drives each of those interactions, including touch through pointer events. It runs in CI.

## Usage in Harmonica

A music editor could integrate the public APIs in its input handlers.

- Replace `camera`, `toWorld` and the wheel handler with a `Viewport({ minZoom: 0.45, maxZoom: 2.4 })`, and keep the scene, renderer, router and accessibility layer across view changes. A pan or zoom then calls `renderer.setView` and redraws, instead of re-recording the whole board. Zoom also follows the pointer.
- Card frames and connectors: `Card`'s frame with `onMove` (or a drag preview committed per move), and `route()` with `drawArrow()` in the clean look (dashed, with its label on the line) in place of `drawConnectorArrow()`.
- `Gestures` replaces `dragState`:
  - `press` hit tests for a note, a title bar or empty board;
  - `drag` calls `collabDoc.moveBoardCard` or `viewport.panBy`;
  - `dragEnd` on a note applies the pitch step.

  Pinch zoom comes with it. Whether a card move becomes one Codec operation per move or one at drag end stays Harmonica's choice.

## What stays in the playground, for now

- **Its content:** the demos, the collage, the samples added to the board, the saved layout, and the keys it gives connector ends (icons, content, windows).
- **Its own panel sections:** `ui/chrome.ts` builds the playground's toolbar and inspector from the toolkit's panels and board controls. It adds only the devtools section, pasting SVG, the level-of-detail toggle, its hints and its actions.
- **Its demo icons' pictures:** `ui/features.ts`, the glyph drawn inside each tile and its color. The icons themselves and the demos' frames are the toolkit's `Desktop` and `Windows`.
- **Its 3D hosts:** the floor host for the room in 3D, and the capture of a part of the page for a 3D screen, which it sets on the board.

## Next

The handout's list is done, and so are the three items after it (subpath exports, the React hook and text that fits its box). The next step on the roadmap is the 2-camera recording setup.
