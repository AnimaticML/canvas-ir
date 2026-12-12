# World documents

`@canvas-ir/world-document` is an optional TypeScript authoring library backed by
ML Collab Codec. A World stores authored scene and component state, resource
references, views and timing as a versioned Codec tree. Applications turn
authored data into engine objects and own resource loading, component behavior
and simulation. The drawing IR in `packages/core` has no dependency on this
package. See the [product design](design.md) for the workflows this format supports.

## Build the isolated Animanta editor

Use the repository's pinned Bun and Codec, with the target Shell checkout
prepared using its frozen dependencies. Run this from the Canvas IR root.

```sh
bun packages/playground/scripts/build-shell-world.ts "$shell_checkout" \
  1.0.0 https://animanta.com /absolute/path/world-1.0.0
```

Build the second release with version `1.0.1` and a separate output directory.
Supply `release.json` and each exact asset listed in its manifest to Shell.
The editor saves every change through the Shell document authority and keeps
authored World IDs, view assignments and resource references. A World with
room components (`canvas-ir.mesh`, `canvas-ir.light`, `canvas-ir.surface`) is
shown in 3D: drag to orbit, scroll to zoom, click a piece to select it. A writer
can add a box, ball, column or lamp (the World pins the components it needs),
move and turn the selected entity or camera, recolor it and remove it. Until a
room has a light of its own, the view lights it, and its floor grid is only in
the view. Other Worlds use the Playground preview, with placeholders for
external models. Shell owns import, sharing, revision history and renderer
selection.

## Edit a local world in the Playground

Open the [World editor](https://animaticml.github.io/canvas-ir/world/) or try
the scripted [World document demo](https://animaticml.github.io/canvas-ir/world-demos/document.html).
The other scenarios are on the [World demos index](https://animaticml.github.io/canvas-ir/world-demos/).

```sh
bun run bootstrap:codec
bun install --frozen-lockfile
bun run --cwd packages/playground dev
```

Open **World editor** from the Playground, or go directly to `/world`.
Choose **Interview template** or **Open .world** for a local tagged file of
either schema version. Click an entity in the preview or select its ID in the
inspector. Enter local coordinates in the world's units and choose **Apply
position**. For a nested entity, the
inspector names its coordinate origin.

In **Virtual view**, select an occurrence, then set its **Camera**. **World
default** clears the override when the document defines a default. **Overview**
fits the supported geometry and works for documents without authored views.
**Undo** reverts the last applied position or camera assignment. **Save .world**
downloads tagged source that you can reopen to continue editing. If a file
fails validation, the editor shows the diagnostic and keeps the current scene.
When a valid file or the interview template would replace unsaved edits,
**Save and open** downloads the current world before switching. **Discard
changes** switches immediately. **Cancel** keeps both the edits and undo history.

A world in pixels, such as a Playground board saved with **Save Playground
.world**, gets a 2D preview: native drawings are drawn from their operations
and every other entity is a labeled marker at its position, so any of them can
be moved by ID. The board opens the result again (see
[Playground world](playground-world.md)). Other worlds use the 3D preview,
which renders `person`, `table`, `movable`, `destination`, and `obstacle`
with simple geometry. The last three kinds are also supported in the
[World actions demo](https://animaticml.github.io/canvas-ir/world-demos/play.html).
3D views use
authored camera positions and targets. 2D views use a fixed orthographic frame
centered on the target in the XY plane. Other component kinds, parameters,
external resource references and elements with undeclared tags stay in the
file. The editor reports them without running component behavior or loading
assets. All file operations are local.

Run the browser regression with
`bun run --cwd packages/playground scripts/check-world.ts` after installing the
repository's Playwright Chromium.

Share live, with a room name, edits the open World together with whoever joins the same room: see
[Editing a World together](rooms.md#editing-a-world-together).

## Run the interview example

From the workspace root, with Bun and Git installed:

```sh
bun run bootstrap:codec
bun install --frozen-lockfile
bun run packages/world-document/example/interview.ts
bun test packages/world-document
```

The bootstrap builds the pinned Codec checkout. The [interview fixture](../packages/world-document/fixtures/interview.world)
defines a table, two people, two cameras, and two shot occurrences that share the
world. Its asset URIs illustrate external references. The example opens the tagged source, saves JSON, reopens it, moves the
table, changes the reverse-shot camera, then undoes both edits.

## Schema versions

The JSON model declares `schemaId: "canvas-ir.world"` and `schemaVersion: "3"`.
The tagged source declares `version="3"` on the root. Version 1 and 2 files
(JSON and tagged source) still open: each version only adds to the one before,
so they are upgraded on read and saved as version 3.

Version 3 adds an entity `rotation`: how it is turned in its parent's frame.
In 2D it is an `angle` in radians that turns +x toward +y (clockwise on screen
when y is down); in 3D a quaternion `x`, `y`, `z`, `w` (normalized when used).
A child is placed and turned in its parent's turned frame: `projectWorld`
gives each entity its authored `rotation`, and `worldPosition` and
`worldRotation` in the world. A rotation of the wrong shape for the space is
diagnosed.

```html
<entity id="arm" kind="arm" position.x="10" position.y="0" rotation.angle="1.5708">
  <entity id="hand" kind="hand" position.x="5" position.y="0" />
</entity>
```

Version 2 adds:

- `profile` on the root names the dialect a file targets, such as
  `canvas-ir.board@2` for the Playground board. A consumer reads what it
  supports, keeps the rest and reports it.
- `units` (`m` or `px`) and `y` (`up` or `down`) declare the coordinate
  convention. Without them the conventions below apply.
- `parameters` on the root holds profile settings, such as the board's flags.
- An entity may hold one native `drawing`: its Canvas IR groups and operations,
  one `group` or `op` element each, in drawing order (see below).
- Elements with tags the schema does not declare are kept as they are and
  listed as `opaque` by `projectWorld`.
- A resource may declare its media `type` and a `digest` (`sha256-` and the
  base64 SHA-256 of its content). A `document` element references another
  document by `format`, `format-version`, `target` (its document ID) and an
  optional `revision`; an entity names it in `document` (see
  [references and resources](#references-and-resources)).
- An entity's optional `owner` names the participant whose private region its
  subtree is. A plain authority ignores it. A restricted room shows that
  subtree only to its owner (see
  [private regions](world-runtime.md#private-regions)).

Every element has a stable ID unique within the document. The root ID identifies the authored world, and
views each have their own occurrence IDs.

```html
<world id="interview" version="1" space="3d" default-camera="wide">
  <view id="opening" />
  <view id="close-up" camera="detail" />
  <camera id="wide" target="table" position.x="0" position.y="2" position.z="3" />
  <camera id="detail" target="guest" position.x="1" position.y="1" position.z="2" />
  <entity id="table" kind="table" position.x="0" position.y="0">
    <entity id="guest" kind="person" resource="person-model" position.x="1" position.y="1.2" />
  </entity>
  <resource id="person-model" uri="assets/person.glb" />
</world>
```

- The root chooses `space="2d"` or `space="3d"`. Coordinates are in meters.
  The 2D plane has +X right and +Y up. 3D uses right-handed axes with +X
  right, +Y up, and +Z toward a viewer looking straight at the XY plane.
  A 3D position with no Z starts at local Z = 0. Adapters convert coordinates
  for renderers that use other conventions.
- Entities may contain entities and cameras. Position is a translation relative
  to the enclosing entity, or to the world origin for top-level elements. An
  optional `relative-to` entity ID selects a different origin while leaving the
  containing element intact. Cameras look toward their required target entity.
- A resource declares an external URI. An entity's optional `resource` names
  that declaration by ID. The application resolves URIs. An optional view
  `camera` selects a camera for that occurrence. When omitted, the world must
  supply `default-camera`.
- An entity's `kind` selects a statically registered application component.
  Optional JSON `parameters` are passed as authored. The app owns the component
  registry, parameter validation and behavior.

### Component pins

```html
<component id="breakable" name="canvas-ir.breakable" declaration="1.1.0" implementation="1.1.0" />
<entity id="clay-screen" kind="breakable" component="breakable" position.x="0" position.y="0">
  <script type="application/json">
    { "parameters": { "width": 3, "opening": 1.3, "broken": true } }
  </script>
</entity>
<resource id="brick" uri="assets/brick.glb" revision="sha256-…" />
```

A `component` element pins a component: its `name`, the `declaration`
version its authored data follows and, optionally, the `implementation`
version that wrote it. An entity names its pin in `component`; its
`parameters` are then the component's authored properties. A resource's
optional `revision` pins the content it was authored against. Pins carry no
code. Four things are separate:

| Concern                                | Where it lives                                                |
| -------------------------------------- | ------------------------------------------------------------- |
| Which dialect the file targets         | The root `profile`, checked by the consumer                   |
| Which data version an instance follows | The `component` pin's `declaration`                           |
| Which code may run for it              | The host's installed catalog and its admission policy (Shell) |
| Which asset content it uses            | The resource's `revision`                                     |

The host passes its installed `ComponentDeclaration`s to `componentStatus`.
An installed declaration reads data of the same major version and an equal or
older minor version; a newer minor version only adds optional properties.
Each pinned instance is `supported`, `invalid` (its data fails validation),
`missing` (not installed) or `incompatible` (saved with a newer or other major
version). `checkComponentWrites` refuses a candidate that changes the
parameters or pin of an instance the host cannot read, before the saved
document is replaced; its placement and every other element stay editable,
and its data is kept as it is. `pinComponent` adds a pin or moves it to an
installed version, in the same transaction as the edit that needs it, so one
undo reverts both. Migration across major versions, replacement of a
component with existing history, and loading code are out of scope here.

#### Declarations, actions and the catalog

A `ComponentDeclaration` is plain data: the component's `name`, its
`declaration` and `implementation` versions, a JSON Schema of an instance's
`parameters` (`properties`), its `actions` and its `events`. An optional
`validate` adds invariants across parameters that a schema cannot state.
`parameterProblems` checks an instance against both. Each action declares
the role that may run it (`author`, `player` or `system`), the schema of its
parameters, and the instance parameters it `writes`. The code is separate: a
`ComponentImplementation` gives a handler per action for one implementation
version.

```ts
const chartV1: ComponentDeclaration = {
  name: "canvas-ir.chart",
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: {
    type: "object",
    properties: { kind: { enum: ["bar", "line"] }, series: { type: "array" } },
  },
  actions: { addPoint: { role: "author", params: point, writes: ["series"] } },
  events: { picked: { payload: point } },
};
catalog.install(chartV1, chartCode);
client.transact((builder) => {
  runAction(builder, world, {
    catalog,
    request: {
      entityId: "visits",
      action: "addPoint",
      role: "author",
      params: { label: "Tue", value: 5 },
    },
  });
});
```

A `ComponentCatalog` holds what a host has installed, and `install` adds
entries while documents are open. `runAction` runs an action in one
transaction. It refuses an instance whose component is not supported, an
undeclared action, the wrong role, invalid parameters, a missing
implementation and any write outside the action's `writes`. The host maps
people and agents to roles, and agents use the same actions as people.

A room admits a candidate only if it is a valid World. It may not write an
instance the catalog cannot read, leave a written instance invalid, or add an
instance of a component that is not installed. A player may only make the
writes a player action declares. The room reads its catalog at each decision,
so a component installed while people edit applies from then on, and their
other edits go through. The room and its clients must install the same
entries; deciding who may install them, and distributing them, is the
Shell's job.

Runtime state is rebuilt by the host from authored properties. The
[breakable wall](playground-breakable.md) is the worked example: version 1.0
holds its size, passage and threshold; version 1.1 adds `broken`, written
only by the commit action. Damage during play is not saved until it is
committed.

#### Bodies

```html
<component id="body" name="canvas-ir.body" declaration="1.0.0" implementation="1.0.0" />
<entity id="token" kind="movable" position.x="-2" position.y="0" position.z="0">
  <entity id="token-body" kind="body" component="body" position.x="0" position.y="0" position.z="0">
    <script type="application/json">
      {
        "parameters": {
          "mass": 1,
          "friction": 0,
          "restitution": 0,
          "collider": { "shape": "box", "size": 0.4 }
        }
      }
    </script>
  </entity>
</entity>
```

An entity has one component. A thing gains more by composition: a child
element holds each added component. A `body` child (`canvas-ir.body`,
`bodyV1` in `@canvas-ir/world-example/body`) makes its parent physical, with a
typed `mass` (0 is static), `friction`, `restitution` and `collider` (a `box`
with an edge `size`, a `sphere` with a `radius`, or a `capsule` with a
`radius` and `height`). Version 1.1 (`bodyV11`) adds colliders read off the
thing's drawing, for 2D hosts: its convex `hull`, and its `outline` for static
ground. Version 1.2 (`bodyV12`) lets a box have three edges, `extent`, in place
of one `size`. `bodiesOf(world)` reads every body for a physics host,
and refuses one it cannot read rather than guessing. Other consumers keep
bodies as authored.

#### Meshes, lights and surfaces

`@canvas-ir/world-example/room` declares three components for 3D rooms, each
an element placed and turned like any other. A `mesh` (`canvas-ir.mesh`,
`meshV1`) is a `box` with an `extent`, a `sphere` with a `radius`, a
`cylinder` with a `radius` and `height`, or flat `ground` with an `extent`;
it has a `color`, a texture by its element's `resource`, and `unlit` to show
either as it is. A `light` (`canvas-ir.light`, `lightV1`) is `ambient` along a
`direction` with a `ground` color, `directional` along a `direction`, or a
`point` at its position, with a `color`, an `intensity` and `shadows`. A
`surface` (`canvas-ir.surface`, `surfaceV1`) is `width` by `height` meters and
shows the document its element references; `window` names the part it shows.
`roomOf(world)` reads them and refuses one it cannot read, by version or data,
or a surface without a document reference. `buildRoom(scene, room, resources)`
in `@canvas-ir/world-example/room-babylon` builds the meshes and lights in
Babylon.js, `addBodies` makes meshes with a `body` physical, and `moveRoom`
follows edits. The Playground's lighting page and its 3D room are built this
way.

#### Characters

`@canvas-ir/world-example/character` declares a `character`
(`canvas-ir.character`, `characterV1`): a rigged model named by its element's
`resource` (a glTF), with an optional standing `height` in meters. It gains
more as child elements. A `motion` (`canvas-ir.motion`, `motionV1`) plays a
recorded take named by its own `resource`, from `start` seconds, at `rate`,
looping or not, optionally for another `person` the take saw. A `face`
(`canvas-ir.face`, `faceV1`) says what drives the face, the `motion` or a
live `camera`, with expression `weights` held on top. Takes and models stay
resources with a media type and a digest. `charactersOf(world)` reads them,
and refuses a part it cannot read, a part without its resource, or a motion
or face outside a character.

### References and resources

```html
<document
  id="sketch-board"
  format="canvas-ir.world"
  format-version="2"
  target="board"
  revision="1"
/>
<document id="live-board" format="canvas-ir.world" format-version="2" target="board" />
<resource id="badge" uri="samples/badge.svg" type="image/svg+xml" digest="sha256-qv09…" />
<entity
  id="tablet"
  kind="surface"
  document="sketch-board"
  position.x="0"
  position.y="1"
  position.z="0"
/>
```

A `document` element stores a reference, not the other document's content.
The referenced document keeps its own authority, history and permissions,
and no transaction spans both. With a `revision` the reference shows that
revision; without one it follows the latest. `resolveDocument(ref, source,
reads)` opens it through the host's `DocumentSource`, under the viewer's own
grants, and reports `ready`, `missing`, `forbidden`, `unavailable` (the
revision is no longer kept) or `unsupported` (another format, or a format
version this host cannot read).

A `ResourceLoader` loads resources through the host's fetch and reports each
as `loading`, `ready`, `missing`, `forbidden` or `mismatch`; content that
fails its `digest` is not used. `digestOf(bytes)` computes a digest to store.
The worked example is `packages/world-example/test/references.test.ts`: a
tablet World shows a board at a pinned revision and another view of it at
the latest, and loads an SVG sample by digest.

To show a referenced document as a live space that people edit in place, with items the host can drag, see [Mounting other documents in a World](mounts.md).

### Native drawings

```html
<entity id="drawing:note" kind="drawing" position.x="0" position.y="0">
  <drawing id="drawing:note/ir">
    <group id="note" />
    <op id="note/o0" kind="fill" group="note" paint="#ffd75e">
      <script type="application/json">
        { "transform": …, "path": … }
      </script>
    </op>
  </drawing>
</entity>
```

A `group` carries the Canvas IR group's `parent` and `meta`. An `op` carries
every field of the Canvas IR operation except `id`, which is the element ID.
Element IDs are unique across the world, so the host resolves them first: the
Playground saves each one under its root's name, as the board's scene does.
`projectWorld` validates each drawing as a Canvas IR document and returns it in
`drawings`. Because each operation is its own element, Codec merges concurrent
edits to different operations, or to different fields of one, and undoes one
edit without touching another. A drawing packed into one string parameter
conflicts on any two concurrent edits.

Drawings belong in the document while people edit their strokes one by one.
Large or imported artwork belongs in a resource.

The placement model supports translations and camera targets. Time mapping,
runtime instance identity, render settings and temporary inspection cameras
belong to the execution or viewing application. See the
[world runtime integration issue](https://github.com/AnimaticML/canvas-ir/issues/8).

## Read, edit, and validate

`openWorldSource` and `openWorldJson` return a Codec table or diagnostics.
`worldToJson` and `worldToSource` save the table. `projectWorld` reads the world,
including resolved entity and camera positions, by stable ID. Forward references
are resolved after the whole document is available. Errors identify the schema
version, invalid field, missing or mistyped target, or placement cycle.

Call `moveEntity`, `moveCamera` or `setViewCamera` with a Codec `ChangeBuilder` to produce
reversible operations. `insertDrawing` adds a drawing to an entity.
`insertDrawingOp`, `insertDrawingGroup`, `setDrawingOp`, `setDrawingGroup` and
`removeDrawingNode` edit one operation or group; the setters write only the
fields that changed. `drawingJson` builds the JSON model node of a drawing. For local editing, apply them with `applyWorldChanges`
and use Codec's `invertChanges` to undo on the resulting table. For collaborative
editing, use Codec's transaction and undo APIs. Register `worldSchema` and
`validateWorldCandidate` with the trusted authority so it checks world references
and placement on the final candidate.
