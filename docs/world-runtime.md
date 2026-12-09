# Running and observing a world

The execution API provides a root simulation clock, independently mapped child
clocks, fixed-step providers and scheduled events. The observation API can
capture and query a Canvas IR Scene at an established state. The examples use
these APIs together with Codec-backed world documents.

## Open the browser demos

[World demos](https://animaticml.github.io/canvas-ir/world-demos/) includes
[3D interview](https://animaticml.github.io/canvas-ir/world-demos/interview-3d.html),
[World document](https://animaticml.github.io/canvas-ir/world-demos/document.html),
[Cinema](https://animaticml.github.io/canvas-ir/world-demos/cinema.html),
[Observation](https://animaticml.github.io/canvas-ir/world-demos/observation.html),
[World actions](https://animaticml.github.io/canvas-ir/world-demos/play.html),
and the [World editor](https://animaticml.github.io/canvas-ir/world/).

After building the Playground, run
`bun run --cwd packages/playground scripts/check-world-review.ts` to test the
production files under `/canvas-ir/` locally. Pass an HTTPS base URL to run the
same browser checks against a deployment.

## Run the examples

From the repository root, with Bun and the workspace dependencies installed:

```sh
bun run bootstrap:codec
bun install --frozen-lockfile
bun run packages/runtime/example/physics.ts
bun run packages/observation/example/scene.ts
bun run packages/world-example/example/run.ts /tmp/canvas-ir-world-demo
bun test packages/runtime packages/observation packages/world-document packages/world-example
```

The last example prints observation metadata and writes SVGs to the supplied
directory. The interview uses the authoring fixture with a front-elevation
projection and simple shapes. The two shots reuse the scene at overlapping
source times. They have individual camera crops and another crop for temporary
inspection.

The shot ranges live in a host document,
[`interview.sequence`](../packages/world-example/fixtures/interview.sequence)
(schema `canvas-ir.sequence` version 1). It names the World it cuts by
document ID, and each `shot` places one of the World's views (an occurrence)
with a parent start, source start, duration and optional rate. The World does
not reference the sequence. Opening it against a World reports a different
World, a missing view, or a view placed twice. A reprise is a second view in
the World. The sequence reopens from its JSON or tagged source with the same
shot and occurrence IDs, and captures keep their authored sources. The cinema uses a Planck-driven visitor and a procedural color reel
as the sampled media provider.

### Interview cameras in 3D

```sh
bun run packages/world-example/example/serve-interview-depth.ts
bun test packages/world-example/test/interview-depth.test.ts
```

Open the local URL printed by the example. It loads the same v1 interview
fixture and renders one Three.js scene of simple meshes through the two
authored camera poses. Each viewport displays the authored ID returned by
the Three adapter's center ray pick and the projected subject size in pixels.
The second row moves camera A a quarter of the way toward its target. Camera
B keeps its framing. The headless check covers both picks, the projected
bounds and the unchanged document revision, execution clock and fixed-step
count during capture.

Both interview examples map parent time to source time over half-open
placement ranges. At capture, they accept rounding differences on the scale
of the mapping's floating-point operands. They use the established clock
reading in the result. Other source instants require historical state.

## Execution contract

### Tick-indexed world actions

The [World actions demo](https://animaticml.github.io/canvas-ir/world-demos/play.html)
loads a Codec fixture with a token, a destination and a static obstacle. A
browser button and a programmatic host both submit a typed `move-to` command
with a correlation ID and the same stable authored IDs. `ActionSession` in
`@canvas-ir/runtime/actions` queues commands for a positive future tick.
Submissions outside that range reject immediately. At the start of each tick,
host rules decide queued commands in submission order before stepping the
backend. The outcome records whether the intent was accepted, while the
terminal event records completion, replacement by a newer move, or a stop
after 30 ticks without measurable progress. The host sets that policy. Moves
complete within 1 mm of the target. Each play session has its own execution
and clock identity, even when they use the same authored document.

Action payloads are captured as JSON values at submission. They support
finite numbers, acyclic records, and dense arrays without extra properties.
Unsupported payloads reject as `invalid-intent`. The snapshot follows JSON
semantics, so negative zero becomes zero and repeated references become
independent values. The rule and the callers reading outcomes receive
independent copies, and the tick rate is fixed when the session is created.
If a rule disposes its own session, its returned decision is still recorded.
Later commands are discarded and the backend does not step for that tick.

The prototype binds each entity that has a `body` to a Babylon/Havok body by
authored ID (see [bodies](world-document.md#bodies)). Files without bodies keep
the physics their kind implied before: `movable` is a box of mass 1 and
`obstacle` a static box. Its host rules reject non-movable sources and non-destination
targets. The engine interface lives in the adapter. Codec is used to load the
initial document, while actions, outcomes and body transforms live in one
disposable session. The observation provider draws detached top-down views
and reports the same authored IDs. Switching the crop leaves the session
clock and physics state intact.

For an author-to-play round trip, use a 3D `.world` containing `movable`,
`destination`, and optional `obstacle` entities. Move an obstacle in the
World editor and save the file, then use **Open play board** in World actions.
The object and destination lists use IDs from the imported board.

Open the [phone tabletop check](https://animaticml.github.io/canvas-ir/world-demos/play.html?tabletop)
for a second input path with the bundled board or a supported imported
`.world`. Choose **Object** for marker 10 and **Destination** for the goal
zone. Changing the selection or replacing the board requires a new camera
frame before confirmation. Print the DICT_4X4_50 marker
sheet and arrange anchors 0, 1, 2, and 3 clockwise from the top-left corner
of a rectangle. Keep them fixed and attach marker 10 to the movable piece.
Start the rear camera and slide the piece to the right-center goal zone.
The four anchors calibrate the goal outline and piece marker drawn on the
video. A fresh detection inside that outline enables **Confirm marked move**,
which submits the same `move-to` as the desktop button. Losing calibration
or going 250 ms without a current frame clears the marks and disables
confirmation. Losing only the piece hides its marker and disables confirmation.
Reacquisition
can restore an unconfirmed proposal. After confirmation, the piece must
be observed outside the goal before returning to submit another move.

The headless comparison replays the same tick-indexed commands into fresh
instances with the same initial document and Havok build. Advancing one tick
at a time yields the same ordered decisions and reported state as advancing
the whole interval. This checks independence from advance boundaries for the
fixture. It makes no guarantee about different backends or Havok versions,
cross-device floating-point equality, timed input capture, or replay without
the original command trace.

```sh
bun test packages/world-example/test/play.test.ts
```

### World clocks and events

- Use seconds for clock values, intervals and provider steps. Each execution
  has a caller-supplied instance ID, a root clock starting at zero and its own
  providers. Register providers on an instance when the host has finished
  initializing them.
- `advanceTo(t)` executes all fixed steps and events through the inclusive
  endpoint `t`. The next step time is registration time plus the tick index
  divided by the provider frequency. Callers can advance at render time or
  advance headlessly to the same absolute endpoint. Comparisons use ordinary
  JavaScript numbers. Use a common calculated timestamp when an event must
  coincide exactly with a particular tick.
- At a shared timestamp, simulation steps run in registration order before
  events. Events at that timestamp run in insertion order. A callback can
  enqueue more work at the current time, behind events already queued for that
  time. A request earlier than the current time returns the current clock and
  a late status. The host decides how to reconcile late input.
- Cancel a queued event with its handle. Disposal clears pending events and
  releases registered providers. Failure in a step or event stops the instance
  because its providers may have advanced partially. To bound recursive
  scheduling, attempting to deliver more than 10,000 events at the same root
  timestamp stops the instance with `Event delivery limit exceeded`. The count
  carries across advance calls and resets when the root clock moves forward.
  Cleanup is still available after either failure.
- `advanceRealtime(elapsed, limit)` advances at most the supplied limit,
  defaulting to 0.1 seconds, and returns the discarded wall time. For offline
  playback use `advanceTo`, which processes every step through the target.
- A child clock uses an anchored rate relative to its parent. Pause freezes its
  current reading, seek moves its anchor, and resume continues from the new
  reading. Running descendants follow their parents. Scheduling and fixed
  steps use the root clock. Sample providers can use any clock, report pending
  with a reason, and sample explicitly requested times without changing clocks
  or delivering events. Sample functions must be side-effect free.
- A placement has a half-open parent range and a source start and rate.
  `sourceTime` maps a parent instant to a source instant before sampling.
  A repeated placement can map to the same source instant and will yield the
  same sample from a deterministic provider. Rewind of a live simulation is
  unsupported. Reset by creating a new instance. Replaying a previous run
  requires matching initial state or a checkpoint, inputs, and compatible
  provider and resource versions.

### Design decisions

OpenTimelineIO expresses a clip's source range in source coordinates and uses
the parent coordinate system for placement. The runtime adopts that separation
through `SourceRange`. The first API uses seconds and positive, constant rates.
Frame and sample conversion belongs to the provider. [OpenTimelineIO time ranges](https://opentimelineio.readthedocs.io/en/latest/tutorials/time-ranges.html)

The paused child clock follows the local-time and hold-time idea in Web
Animations. Harmonica's `PracticeTransport` anchors wall time to musical beat
position and converts elapsed milliseconds using its tempo. Its playback engine
also schedules against a separate audio clock. The runtime supplies local
seconds, while each music provider owns the beat, tempo and audio clock mapping.
[Web Animations timing model](https://www.w3.org/TR/web-animations-1/#timing-model) · [Harmonica transport](https://github.com/alexandr-panchenko/harmonica/blob/8ef45d73f3a113a70092153f1a659abc6f50f5dd/src/practice/PracticeTransport.ts#L48-L119) · [Harmonica audio playback](https://github.com/alexandr-panchenko/harmonica/blob/8ef45d73f3a113a70092153f1a659abc6f50f5dd/src/audio/PlaybackEngine.ts#L166-L221)

Godot separates physics ticks from rendered frames. This API uses the same
separation and leaves interpolation to the renderer. Canvas IR's `Player.seek`
is a useful precedent for seeking without running scripts. The Planck example
calls the existing adapter once per scheduled tick. The current Havok machine
continues to configure its engine's own substeps. [Godot physics interpolation](https://docs.godotengine.org/en/stable/tutorials/physics/interpolation/physics_interpolation_introduction.html) · [Canvas IR Player](../packages/core/src/timeline.ts) · [Planck adapter](../packages/physics/src/index.ts) · [Havok machine](../packages/playground/src/machine.ts)

## Commit, retry and restart

A room holds the World as the Codec authority and orders every edit, from
editors and from runtime sessions alike. It does not run the simulation.
`WorldRoom` and `PlaySession` in `@canvas-ir/world-example` show the contract
on the breakable wall and the tabletop challenge.

- A run starts from one World revision and steps physics on its own. It writes
  back only through a commit: one Codec transaction, here `commitBreak`, which
  sets the wall's `broken` and moves its pin to 1.1.
- Provenance. The request's `baseRevision` is the revision the run read. The
  room records the run's tick beside the request ID and the committed revision.
- Retry identity. A commit is a Codec request with a replica and sequence
  number. A retry sends the same bytes. The room answers a request it already
  decided with the stored receipt and changes nothing.
- A changed target. The commit carries guards on what the run read: the wall's
  authored parameters at the base revision. If an editor changes them during
  the run, the room rejects the commit as stale and the run's result stays
  runtime state. A run that already has the edit does not author the commit.
  Edits to other elements are rebased and kept.
- Checkpoint. The room's private checkpoint holds the World's authority state
  (rows, retained transitions, receipts, so the pinned components and
  resources come with it), the provenance log, and each run's resume record:
  base revision, confirmed turns, tick, and its client session with any commit
  in flight. A viewer joins from a bootstrap instead.
- Restart. The room restores from its checkpoint. A run rebuilds its board
  from the base revision, replays its confirmed turns to the same tick and
  state, and resends its commit. The commit applies once whether or not it
  reached the room before the restart.
- Undo. Undoing the commit reverts `broken` and the pin in one step and keeps
  other edits. It does not rewind the run: elapsed ticks, the broken wall in
  the running board and the challenge result stay. Replay means a new run from
  a revision and its inputs.

Hot-apply of authored edits into a running simulation and client prediction
are deferred until a scenario needs them.

## Private regions

An entity's `owner` makes its subtree private. The card table example
(`CardTable` in `@canvas-ir/world-example`) opens a World with a public
`table` and one `hand` per player. It follows the Codec's private tabletop
path: a plain Codec authority whose `authorize` hook re-runs the game rule
and admits only the exact edit it produces for that actor, with
`projectTable` giving each participant only public elements and their own
regions.

- The `playCard` rule moves a card from the player's own hand to the table,
  which makes it public. Playing another player's card, or submitting someone
  else's move, is refused without revealing it.
- A player who reconnects joins from a bootstrap of their current
  projection, not the private events they missed.
- The room keeps each play's envelope while it is in flight. After a restart
  from the room's checkpoint, the rule is installed again, every participant's
  view is the same, a retried play gets its original receipt, and play
  continues.
- The observer's projection is a portable World with no hands. The room's
  checkpoint keeps them and is never sent to a participant.

## Observation contract

Register the scene's source identities when it is built. The observer resolves a
picked operation to its authored source, including through its parent groups.
An unmapped operation has an explicit programmatic source. The result includes
the instance, occurrence, coordinate space, clock readings and state token.

`sceneObservationCapabilities` lists the supported queries and their inputs.
A pick uses a point local to a temporary crop and Canvas IR's existing hit
rules. Bounds use a runtime ID and are returned in scene coordinates. Temporary
cropping translates a detached drawing, so it can use the existing SVG renderer
without interacting with any active camera, document or simulation.

The observer checks the host context and scene revision before and after
capture. Advance the host revision for state changes the Scene does not emit,
such as replacing an authored document. A changed revision or clock produces
a stale result. A host without an established state yields pending. Asking for
a different state token or an isolated probe reports the capability as
unsupported. The built-in capture covers the Canvas IR SVG representation and
marks documents with embedded content or non-default compositing as partial.
External assets need to be available to the SVG viewer. The Three and Babylon
picking APIs inform the separation of runtime identity from local coordinates.
The runnable observer uses Canvas IR's 2D Scene. The optional interview
example has its own Three.js capture and picking code.
[Canvas IR scene queries](../packages/core/src/geometry/scene.ts) · [Three picking](../packages/three/src/index.ts) · [Babylon picking](../packages/babylon/src/index.ts)

## Package boundaries

`@canvas-ir/runtime` has no production dependencies. The physics package is a
development dependency for its runnable provider example. `@canvas-ir/observation`
depends on the Canvas IR geometry and SVG renderer. `@canvas-ir/world-document`
owns the Codec schema and authored operations. The integrated example uses a
small authoring adapter for Codec changes and undo, and registers its physics and
media providers in the host. The optional depth view depends on the Three adapter
only in the example package.
