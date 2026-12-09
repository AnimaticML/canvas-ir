# Playground World migration

The [main Playground](https://animaticml.github.io/canvas-ir/) uses its
existing Toolkit board to restore a saved scene. **Save Playground .world**
exports the current placements and drawings as a [World document](world-document.md)
in the `canvas-ir.board@2` profile: pixels with y down, declared on the root
as `units="px"` and `y="down"`. **Open Playground .world** validates the file
before asking to replace the board stored in the browser. Local saves use the
same Codec source. The first open migrates the browser's Layout v1 data and
retains the original value as a fallback until **Reset layout** clears both
saves. The file lists the authored sample and widget inventory, including
unmodified placements.

Each saved element is an instance of a typed board component. Its `kind`
names the component and its `component` attribute names the pin
(`pin:<kind>`, name `canvas-ir.board.<kind>`, declaration `1.0.0`) written
once per kind before the elements. The ID's prefix says where the element sits
on the board:

| ID prefix  | `kind`                                                               | Parameters                                                      |
| ---------- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| `content:` | the sample's component, such as `badge` or `text-block`, else `card` | `margin` and `fontSize` for text flow                           |
| `sample:`  | the sample's component, such as `d3-chart`                           | `text` (`text-circle`), `visits` (`d3-chart`)                   |
| `windows:` | `window`                                                             | `demo`                                                          |
| `icons:`   | `icon`                                                               | `demo`, and `blend` for Morph's icon                            |
| `widget:`  | `morph`                                                              | `blend`                                                         |
| `work:`    | `work`                                                               | `target`                                                        |
| `drawing:` | `drawing`                                                            | none                                                            |
| `link:`    | `link`                                                               | `shape`, `from`, `to`, `bend`, `color`, `word`, `seed`, `style` |

`BOARD_COMPONENTS` in `src/world/board-components.ts` declares each
component's properties as a JSON Schema, so any host can check an instance with
`componentStatus`. The board reads an element only when its pin is one it
installed and its data is valid; otherwise the element is kept, written back
and reported, as for any other content it does not read.

Each drawing is native World data: an entity of kind `drawing` holds one
element per Canvas IR group and operation, saved under its scene ID (the root
group's name, a slash, the member's name). A connector is a `link` element:
its ends name the World elements they hold in `target` (a drawing's group, or
`icons:`, `content:` or `windows:` elements), and its drawn arrow is a native
drawing inside it. When another editor moves what an end holds, the board
draws the arrow again on opening. Board flags (`inventory`, `drawings`) and the
list of removed content are parameters on the root.

The board opens any 2D World file. What is outside its profile (a resource,
camera or view, an entity of another kind, an entity with references or
parameters the board does not read, an element with an undeclared tag, an
unknown root parameter) is kept as it is, written back on save, and listed
before the board is replaced; `openBoard(source)` returns the same list as
`notes`. A 3D World is refused. Each saved drawing must have one named root
group containing all its operations. Drawings with overlapping scene IDs, or
invalid board content, are rejected before replacing the board. An invalid
import leaves the board and its autosave in place.

Files in the `canvas-ir.board@1` profile (`kind` holds the category, the
component sits in `parameters.component`, connectors in their group's `meta`)
and files saved before any profile (schema version 1, with each drawing packed
into a `document` string parameter and the flags as marker entities) still
open; the next save writes them in profile 2. The
[World editor](world-document.md#edit-a-local-world-in-the-playground) opens
board files in a 2D preview and moves any entity by ID; when it moves a
drawing, the board applies the offset to the drawing's operations.

**Export Canvas IR** downloads the board's drawing as rendered, as Canvas IR
JSON for other tools, like **Export SVG**. It does not reopen as a board.

| Content                        | Current file behavior                                                             | Remaining authoring work                                 |
| ------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Bundled samples                | Authored references and placements for SVGs, D3 charts, and HTML and 3D instances | Extend instance authoring to the remaining samples       |
| Desktop icons and demo windows | Authored widget references and icon and window placements                         | Migrate settings for widgets beyond Morph                |
| Drawings and connectors        | Native groups and operations under their scene IDs; connectors as `link` elements | Share more component operations through the document API |
| Live demos                     | Existing hosts restore interaction when their controls are opened                 | Record authored settings for more demos                  |

For authored drawing groups, `window.playgroundWorld` exposes `list()`,
`read(id)`, `add(irDocument)`, `move(id, { x, y })` and `remove(id)`.
The coordinates passed to `move` place the top-left of the drawing's geometry
bounds. Use the drawing's root group ID for later operations. `add` validates
a single-group-root Canvas IR document and returns its root ID. These
operations use the live Toolkit board and its autosave. Use
`readComponent("icons:morph")` to inspect a widget reference and placement
by its stable authored ID. Morph's slider authors its starting blend, which
can also be set through `setMorphBlend(value)` with a number from zero to one.
**Add Morph** and `addMorphWidget({ id, position, blend })` use the same
authoring operation. New instances use IDs such as `widget:second` and share
the `morph` component definition. Their positions and blends are independent.
Pass the instance ID as the second argument to `setMorphBlend` or use
`removeWidget(id)` to delete it. An existing Morph keeps its `icons:morph` ID
on migration. Play animation, viewport and selection belong to their browser
hosts.

The physics sandbox saves its scene as its own World file (profile
`canvas-ir.sandbox@1`, pixels with y down). Each crate, ball and star is an
element of its component (`canvas-ir.sandbox.crate` and so on: `size`,
`color`), turned by its placement `rotation`, with a
[`body`](world-document.md#bodies) child that holds
its mass, friction, bounciness and collider (a box, a sphere, or the drawn
hull, from body version 1.1). `saveSandbox()` returns the pieces as they are
now, and `openSandbox(source)` opens the sandbox with them. The sandbox turns
mass into the density planck.js simulates with. Its stage (walls, ramps and
pegs) belongs to the sandbox and is not saved.

Pelican Ride reads its course from World data (profile `canvas-ir.course@1`):
a `terrain` element with the base height and its features (smooth `bump`s and
`ramp`s), `lake`, `fish`, `checkpoint`, `sign` and `finish` elements, and
`crate`s, each with a `body`. `courseSource(course)` writes a course and
`readCourse(source)` reads one; `startGame(ui, course)` rides it. The bundled
course is `fixtures/pelican.course.world`.

The Goldberg machine on the 3D page is built from World data in its own frame
(profile `canvas-ir.machine@1`, meters with y up): each ramp board, rail, post,
wall, domino, ball and the gate is a `box`, `ball`, `post` or `gate` element,
placed and turned with a schema version 3 `rotation`, with a `body` child for
what is physical (body version 1.2, whose boxes have three edges, `extent`).
A `target` element names the ball that must reach it. `machineSource(design)`
and `readMachine(source)` write and read it, and `buildMachine` takes a design
and turns its frame onto the table. A machine read from its file runs exactly
as the one designed in code. The bundled machine is `fixtures/machine.world`.

The 3D page's room is a World file too (profile `canvas-ir.room@1`, meters
with y up, `src/room-scene.ts`). Its sky and sun are `light` elements, and the
panel's stand is `mesh` elements with `body` children. Each window lifted off
the table as a tablet is a `surface` element: it references the board as a
`document` (format `canvas-ir.world`, target `playground-board`), names the
window it shows in `window`, and stands where its position and yaw rotation
say. The board stays its own document; the room only refers to it. **Save
room** writes the room with its tablets, and **Open room** lifts the windows
it lists where it says and lays the others down; a window not open on the
board is reported. `roomSource(tablets)` and `readRoom(source)` write and read
it. The bundled example with one tablet is `fixtures/room.world`.

**Add sample** opens the same catalog that `listSampleComponents()` returns.
The chooser uses the same authoring operation as
`addSample({ id, component, position })`. The catalog includes
`Badge`, `Chart`, `Star`, `D3 chart`, `Chart.js chart`, `HTML and 3D`,
`Text in a circle`, `Text block` and `Canvas shapes`.
**Text in a circle** accepts up to 240 characters of optional authored text.
Supply it in the chooser or as `text` in the sample record. Omit it to use
the original paragraph. To revise an existing circle, select it and choose
**Edit sample text** in the Inspector, call `setSampleText(id, text)` on
the live board, or use `writeSampleText(layout, id, text)` without a browser.
Leave the field empty or omit the text argument to restore the original
paragraph. If the text exceeds the available space, **Text clipped** appears
below the circle. The full text remains in the document and the editor.
**Text block** restores its interactive link.
The D3 and Chart.js samples show underlying data on hover after reopening.
Each D3 chart can store its own monthly visits series. Supply `visits` when
adding an instance, choose **Edit chart visits** in the Inspector, or call
`setChartVisits(id, visits)` on the live board or
`writeChartVisits(layout, id, visits)` headlessly. The series holds twelve
integers from 0 to 110, in January-to-December order. A chart without a
custom series uses the built-in data.
Select a chart on the board to open its data directly in the Inspector.
The Inspector holds changes to several months until you save them together.
Changes to untouched months survive. If an edited month changes or the
chart is replaced while the dialog is open, the whole draft is rejected.
Use `setChartVisit(id, { month, expected, visits })` on the live board,
`writeChartVisit(layout, id, edit)` for one headless edit, or
`writeChartVisitEdits(layout, id, edits)` for a headless batch.
January has index 0.
Each HTML and 3D instance opens its own working form and spinning cube.
The cube creates its WebGL context the first time it enters the viewport.
If initialization fails, the cube shows **WebGL unavailable** and retries
the next time it enters the viewport.
If an active context is lost, the cube stops drawing and shows
**WebGL context lost**. Rendering resumes when the context has recovered
and the cube is visible.
It pauses outside the viewport and resumes at the previous angle
when it comes back into view. Form entries and the cube's current angle
belong to the browser session.
Give each instance its own ID such as
`sample:badge-copy`. Find these IDs with `listSamples()` and inspect their
reference and placement through `readComponent(id)`. Move or delete an
instance through the ordinary board tools or use `moveSample(id, position)`
and `removeSample(id)`. Positions describe the top-left of the sample's
paint bounds in world coordinates.

The **Margin** and **Text size** controls save their settings on the
**Text around shapes** sample. An agent can edit both through
`setTextFlow({ margin, fontSize })` on the live board or
`writeTextFlow(layout, { margin, fontSize })` without a browser.
Margins range from 0 to 24 pixels. Font sizes are integers from 12 to 20 pixels.
Existing files without these settings open at 8 and 14 pixels.
Dragging a control previews the change as it moves and saves once on release.

To prepare a scene without a browser, import `openBoardLayout`,
`listSampleComponents`, `addBoardSample(layout, { id, component, position })`
and `saveBoardLayout`
from `packages/playground/src/world/board-layout.ts`. The document operation
uses the same IDs and component validation as the editor.
Use `listBoardSamples(layout)` and `readBoardComponent(layout, id)` to
inspect the inventory. Use `writeSamplePosition(layout, id, position)` to
move an instance or `removeBoardSample(layout, id)` to remove it.

From the repository root, inspect a saved Playground file without opening
the browser:

```sh
bun packages/playground/scripts/inspect-world.ts path/to/board.world
```

The command prints a JSON array of authored samples, including their IDs,
positions and any authored parameters. An unsupported file prints the
Playground open error to standard error and exits with a nonzero status.
For work cards, use `inspect-world.ts --works path/to/board.world` to print
each placement ID, position and stored target ID.

Run the native layout checks in `packages/playground/test/board-layout.test.ts`
and the cross-editor checks on `packages/playground/fixtures/board-profile.world`
in `packages/playground/test/board-profile.test.ts`. `scripts/board-fixture.ts`
writes the fixture again.
The browser check exercises migration, programmatic edits, reload, .world
export and import, and a live demo on the main Playground.

```sh
bun run --cwd packages/playground build
bun run --cwd packages/playground scripts/check-world-review.ts
```

## Spatial desk

Open the [spatial desk in Playground](https://animaticml.github.io/canvas-ir/?desk).
The desk starts with two work areas and four placements. Try moving Pelican
Ride from Motion studies beside Lighting Study in Scene studies. Two cards
refer to the same Pelican Ride game and can move independently. Select a
card, choose **Focus** if needed, then choose **Open** to use its native viewer.
**Return to desk** takes you back to the selected card at the same zoom and
position. **Overview** fits both work areas again. Shift-click another card
to add it to the selection, then use **Focus** to frame both.

In the [public desk](https://animaticml.github.io/canvas-ir/?desk), choose
**Find work** and enter part of a title. Choose the result with the intended
coordinates to select and zoom to that placement. Use **Open** to enter its
viewer. Unavailable works do not appear in search.

Choose **Arrow** and drag from Pelican Ride to Lighting Study to connect
the two cards. Choose **Arrow** again to return to moving cards. The arrow
follows the selected placements as you move them. The connection keeps those
same placement IDs in the exported file, including when another card shares
the same work target.

With a keyboard, use Tab to reach a named card and Enter to select it.
Tab to **Open** and press Enter. Using **Return to desk** restores focus to
**Open** with the same card selected.

Choose **Add work** from the desk toolbar to place a work from the fixture
catalog near the selected card. Each addition has its own placement ID.
Scripts can use `window.playgroundWorld.addWork(target, { x, y })`
to add a placement at world coordinates and get its ID. The fixture IDs
are `pelican-ride`, `breakable-wall` and `lighting`.

Use **Save** to export the arrangement and **Load** to open it on another
browser or device. The desk has its own browser autosave. Each placement in
the exported file has a card ID, position and fixture target ID. The local
fixture resolver supplies each viewer route, title and work type.
