# Mounting other documents in a World

A World can show another document as a live space inside it: a score with its instruments on a table, a text document on a desk, a board on a wall. This page is the integration contract for any document format that wants to appear in a World. It covers what the World saves, what the format's element implements, and what the host does once for every format.

The first part is in `world-document` (`src/mounts.ts`, tested in `test/mounts.test.ts`). What is still to build is listed at the end and tracked in [#42](https://github.com/animanta/ml-world/issues/42).

## The idea

- **Each format keeps its own document.** A mounted document keeps its own schema, history, permissions and export. The World stores a reference to it, never a copy, and no transaction spans both.
- **The format ships an element.** An element is a code package with a declaration (name, version, parameters, actions, events) that mounts one document of its format and exposes the document's items to the host.
- **The host does the shared work once.** Selecting, dragging, turning, snapping, pan and zoom, cards and panels, playback time, 2D, 3D and AR drawing, and hand input in AR. An element writes only what is specific to its format: how its items look and what an edit means in its document.
- **The same element runs everywhere.** It runs inside a World on a desk, in a room or on an AR table. It runs alone as the format's own editor (the World runtime with one mount filling the view). It also runs inside other documents that mount a World, such as a video timeline, in a non-editing mode.

## What the World saves

A mount is an entity that pins an element and names a document reference:

```html
<component id="pin:stage" name="example.stage" declaration="1.0.0" implementation="1.0.0" />
<document id="song" format="example.score" format-version="1" target="score-1" />
<entity
  id="stage"
  kind="stage"
  component="pin:stage"
  document="song"
  position.x="0"
  position.y="0.9"
  position.z="0"
/>
```

The mount's own frame (position, turn) says where the space stands, and its parameters say how to show it (for example, which view). The contents come from the referenced document. If the element is not installed, the mount opens read-only like any other missing component.

### Items placed by the World

Each item in a mounted space may be moved by the host. Where the move is saved depends on where it lands:

| The item is moved                                                     | Saved in                                               | Example                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| Inside its space                                                      | The mounted document, by the element                   | A note moved in time; an instrument moved on its stage       |
| Out of its space into the World (only items the element marks `free`) | The World, as a placement of that item                 | An instrument carried from the stage to a corner of the room |
| Back inside its space                                                 | The mounted document; the World's placement is removed | The instrument put back on the stage                         |

A placement is a child entity of the mount with kind `placement` and the item's ID in its parameters:

```html
<entity id="stage~piano" kind="placement">
  <script type="application/json">
    { "position": { "x": 2.5, "y": -0.9, "z": 1 }, "parameters": { "item": "piano" } }
  </script>
</entity>
```

The item still belongs to the mounted document; it is still drawn, played and edited by its element. Only this World's view of where it stands changes, so another World mounting the same document still sees the item in its own space.

Moving content into a different document (a passage of a score onto a text page) is not a move: it is a copy that the receiving element accepts or refuses, like a paste between apps.

## What an element implements

```ts
interface ElementPackage {
  declaration: ComponentDeclaration; // what a World pins
  formats: readonly string[]; // document formats it mounts
  modes: readonly ElementMode[]; // "edit" | "present" | "render"
  mount(context: MountContext): MountedElement;
}

interface MountContext {
  document: OpenedDocument; // opened through the host, under the viewer's grants
  mode: ElementMode;
  parameters: JsonObject; // the mount's parameters
  changed(): void; // the element's items changed: redraw and re-hit them
}

interface MountedElement {
  space(): WorldPosition; // half its size along each axis
  nodes(): readonly ElementNode[]; // items the host may hit, select and drag
  edit(edit: ElementEdit): EditOutcome; // a move or an action, saved in the element's own document
  dispose(): void;
}
```

An `ElementNode` has an ID, a frame in the mount's space (position and optional rotation), an `extent` for hit testing and selection, and a `move` rule:

- `free`: the item may also leave the space.
- `within`: it moves only inside the space.
- `fixed`: it does not move.

Exposing items as nodes, rather than as one opaque picture, is what lets the host's gestures work on another format's items in 2D, 3D and AR without the format implementing them.

### Modes

- **edit**: people and agents change the document; host gestures are on.
- **present**: shown and playable, with no editing.
- **render**: drawn into frames by a host that drives time, such as a video timeline. The same time must always draw the same picture.

## What the host does

- `mountsOf(world)` finds the mounts and their placements.
- `placedNodes(nodes, placements)` gives the frame the host draws for each item.
- `moveItem(builder, {mount, element}, {node, to})` routes the end of a drag. Inside the space it calls `element.edit` and clears any placement; outside, it saves a placement for `free` items and refuses the others.
- `placeItem(builder, mount, {item, position})` and `releaseItem` write or remove a placement directly, for example when an agent arranges a room.

## Still to build

1. **Element packages that a host loads.** A published package layout (declaration, code entry, assets, version) and a loader in the Animanta World editor that installs an element by its pinned version.
2. **Live mounted documents.** Open the referenced document for editing through the host, under its own permissions, and follow its changes live. Today `resolveDocument` opens a document for reading.
3. **Host gestures on element nodes.** Selection, handles and dragging in the 2D desk, the 3D room view and the AR table, all calling `moveItem`.
4. **Modes in hosts.** Present and render hosts, including a host that mounts a World inside a timeline.
5. **A reference element.** A mounted board, whose cards can be dragged within its space and out into a room, as the worked example.
