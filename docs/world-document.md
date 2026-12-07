# World documents

`@canvas-ir/world-document` is an optional TypeScript authoring library backed by
ML Collab Codec. It stores the world and its initial placement as a versioned
Codec tree. Applications turn the authored data into engine objects and own
resource loading, component behavior, and simulation. The drawing IR in
`packages/core` has no dependency on this package.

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
Choose **Interview template** or **Open .world** for a local tagged v1 file.
Click an entity in the preview or select its ID in the inspector. Enter local
coordinates in meters and choose **Apply position**. For a nested entity, the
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

The preview renders `person`, `table`, `movable`, `destination`, and `obstacle`
with simple geometry. The last three kinds are also supported in the
[World actions demo](https://animaticml.github.io/canvas-ir/world-demos/play.html).
3D views use
authored camera positions and targets. 2D views use a fixed orthographic frame
centered on the target in the XY plane. Other component kinds, parameters and
external resource references stay in the file. The editor reports them without
running component behavior or loading assets. All file operations are local.

Run the browser regression with
`bun run --cwd packages/playground scripts/check-world.ts` after installing the
repository's Playwright Chromium.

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

The [Shell provider probe](world-shell.md) uses the same saved interview and World move operation in an isolated local Shell placement.

## Schema version 1

The JSON model declares `schemaId: "canvas-ir.world"` and `schemaVersion: "1"`.
The tagged source declares `version="1"` on the root. Every element has a stable
ID unique within the document. The root ID identifies the authored world, and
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
reversible operations. For local editing, apply them with `applyWorldChanges`
and use Codec's `invertChanges` to undo on the resulting table. For collaborative
editing, use Codec's transaction and undo APIs. Register `worldSchema` and
`validateWorldCandidate` with the trusted authority so it checks world references
and placement on the final candidate.
