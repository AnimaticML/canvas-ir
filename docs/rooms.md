# Rooms

`packages/rooms` puts the playground on Cloudflare Workers and adds rooms: `/rooms/<name>` opened as a WebSocket joins
that room, one Durable Object per room. It is what lets two cameras on different devices record against one clock, and
it holds a World that people edit together.

## Joining

`wss://<host>/rooms/<name>?name=<label>&role=<camera|viewer>`. The room answers with `welcome` (your id and who is
already there), then tells you `joined` and `left` as people come and go.

## Messages

- `{type: "ping", sent}` is answered with `{type: "pong", sent, server}`: the server's clock when it answered.
- `{type: "send", data, to?}` reaches everyone else in the room, or only the peer `to`, as
  `{type: "message", from, data, server}`.

Anything else is answered with `{type: "error", reason}`. The answers are pure functions in `src/protocol.ts`; the Durable
Object in `src/worker.ts` only carries them, keeping each peer on its socket so the room can hibernate between messages.

## One clock

`estimate(samples)` (`src/clock.ts`) turns pings into the offset from a device's clock to the server's: each ping's
server stamp less the midpoint of its round trip, the median over the quickest quarter. Its accuracy is about half the
quickest round trip. Two devices that each add their offset share the server's clock.

## Deploying

`.github/workflows/cloudflare.yml` builds the playground and runs `wrangler deploy` in `packages/rooms` on each push to
main. It needs the repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts edit) and `CLOUDFLARE_ACCOUNT_ID`, and
skips with a notice without them. `bunx wrangler@4.169.0 dev` in `packages/rooms` runs the same worker locally, after a
playground build.

## Editing a World together

The [World editor](https://animaticml.github.io/canvas-ir/world/) has a Room field. Share live joins that room. The room
holds the World: the first person to share offers the World they have open, and from then on everyone, them included,
edits the room's World, which stays there when they leave. The Durable Object holds it as the Codec authority
(`RoomWorld` in `src/world.ts`, over `LiveWorldHost` in `@canvas-ir/world-example/live` and `WorldRoom`) and orders
every edit. Each person (`LiveWorldGuest`) asks the room for a snapshot, joins it with a Codec client, sends each edit as
a request, and takes in the transitions the room accepted and the receipt for its own. Edits show at once and settle
when the room's answer arrives; edits made at the same time by several people end the same for everyone, and undo goes
through the room too. The room names who made an edit by the socket it came on, never by what a message claims, and
what arrives from it is read fail-closed (`live-wire.ts`) before a client sees it.

These go as `{type: "world", data}`, answered as `{type: "message", from: "room", data, server}`, where `room` is the
peer `ROOM` (peer IDs are eight hex digits, so no one else can be it). `data.kind` is `world.open` with
`world: {id, source}` (opens it if the room holds none, then answers as `world.join` does), `world.join` (the snapshot),
or `world.request`. A room with no World answers `world.empty`, and one it cannot open, or a source over 1 MB,
`world.error`. After each change the room keeps a checkpoint (the authority state and the last 64 transitions) in its
storage, so the World survives the room hibernating, restarting or being redeployed. A World stays in its room until
something clears it; nothing does yet.

What is live but not saved goes beside the document (`LiveState`), as ordinary `send` messages between people: each
person's own values, such as what they have selected, newest first, gone when they leave. The editor shows who is in the
room and what each has selected. Only full participants join; private regions (restricted views) are not shared live
yet.

## Recording with two cameras

The motion lab has a Room field. Each device opens the lab, starts its camera and joins the same room name; the status
shows how many other cameras are there and how well the clock is known. Record on any device then starts every camera
in the room at one moment on the server's clock, a little ahead so the order reaches all of them, and Stop stops them
all likewise. Each take keeps `sync`: the room, the camera's name, where its t = 0 fell on the server's clock, and how
far that may be off. `offsetBetween(take, other)` in `@canvas-ir/motion` is what to add to a time in `other` for the
same moment in `take`. A busy device may start a frame or more late; the take records when it really started, so the
takes still line up. On GitHub Pages, which has no rooms, `?rooms=<origin of the worker>` names where they are.

## Depth from two cameras

In a room, each camera also sends what its tracker sees of the body (image points and the tracker's own 3D guess)
about every frame, stamped with the server's clock, and pairs its own frames with the other camera's view at the same
moment, blended between the two views either side. The person calibrates the pair just by moving: the two trackers'
3D guesses give a rough turn between the cameras, and from it the turn and the direction between them are fitted so
that each pair of rays meets as nearly as it can (`calibrate` in `packages/motion/src/epipolar.ts`). The distance in
meters comes from the person's height when it is given in Settings, and else from the tracker's limb lengths. The
status counts the moments it has (40 to start), then says the cameras are giving depth together and how far apart
they are. From then on each frame's body points are where the two cameras' rays meet (`triangulateFrame` in
`packages/motion/src/two-view.ts`), so depth comes from both views instead of one tracker's guess, and each hand two or
more cameras see is turned to how they all see it (`two-view-hands.ts`); a hand this camera doesn't see but another
does is taken from that one, turned into this camera's axes and put at the body's wrist. The points met so are in this camera's frame, so where its phone's motion sensor says it is tilted they are turned level, like the tracker's own (`level.ts`), and the 3D view draws the cameras turned to match. With several people in view (Settings, People), each camera shares everyone it sees, by its own ids; replayed, the take's other people are matched between the cameras and get their depth from both (see Several people in `docs/motion.md`). Live, once two cameras are calibrated, each matches the other people it sees with the other camera's frame by frame (`LivePeople` in `live-people.ts`, kept per camera in `motion/peer-people.ts`): the same nearest-rays rule, as a running average over the last few moments, so a match settles within five frames and follows people who swap places. Each matched person then gets depth from every camera that sees them, like the first, and is solved without the first person's height. Once calibrated, the person's limb lengths are known (from
their height, or as both cameras saw them), and each elbow, wrist, knee and ankle is put at its bone's length from the
joint above it, at the point nearest both cameras' rays (`two-view-lengths.ts`). On simulated takes this takes a few
percent off the limbs' error; the solver already keeps its bones' lengths, so the gain is in their direction.

Each camera's field of view is fitted while calibrating (`CameraRigCalibrator` in `rig-calibrator.ts`): a wrong one
bends the body seen from both, so its upper arms, forearms, thighs and shins stretch and shrink as the person moves,
and the right one is where they keep their lengths best. This needs real movement (arms out and round, a squat, a
turn); with too little the setup's field of view is kept. While calibrating, the status asks for these one at a time
(`CalibrationGuide` in `calibration-guide.ts`): arms out to the sides, arms overhead, a turn to one side and back,
a squat, each until the moments kept show enough of it. Once calibrated it says how steady the limbs stay (a few
percent is good) and whether the fields of view were fitted. The calibrating runs in a worker
(`rig-worker.ts`, built beside the page as `motion-calibrate.js`), so the camera view doesn't freeze while it looks
for the fields of view; where the worker can't load, as under the dev server, it runs on the page. It is looked for on the first calibration and once more
when 160 moments are in, then kept, also when a camera moves.

A tracker takes the person to face it, so a camera that sees them from behind, or turned more than side-on, often
swaps their left and right. While calibrating, the other camera's views are tried both ways round, all of them and
then each moment on its own, and once calibrated each view is, keeping the way whose rays meet best
(`two-view-sides.ts`). On a simulated take whose second camera swaps every frame, the limbs' error falls from 12° to
2°, and with the second camera 130° round, from 16° to 4°.

Phones take different times to capture and track a frame, often 50 to 150 ms, so the other camera's view stamped at
the same moment is of a slightly different moment. Once calibrated, each camera looks every few seconds for the offset
at which the two cameras' rays meet best (`offsetOf` in `two-view-offset.ts`) and pairs its frames with the other's
views that much later; the status shows it. Views also take a while to cross the network, so live each camera holds
its own frames until the other camera's views of their moments have come in, and only then keeps them for calibrating
(`motion/peer-pending.ts`): pairing a frame with an older view would make a fast movement look like two cameras that
disagree. For live depth there is no waiting: a moment past the other camera's newest view gets that view carried on
the way it was going over the last 100 ms, up to 250 ms ahead (`ViewTrack.ahead`), and no depth from it beyond. On a simulated take whose second camera
stamps 120 ms late, the offset is found within 2 ms and the limbs' error falls from 3.8° to 2.1°.

While recording, each camera also keeps the other camera's frames, on its own take's clock, in the take's `other`.
Replayed, such a take is calibrated again from all of its frames and solved from both views (`twoViewTake` in
`two-view-take.ts`), so a take recorded before the live calibration settled still gets depth from both.

With three or more cameras, each is calibrated with every other on its own (`peer-views.ts`), and each frame's body
points are where the rays of all the cameras that see them pass nearest (`triangulateMany` in `two-view.ts`); a take
recorded with them keeps each one's frames (`Take.others`) and is solved from all of them replayed. On a simulated
take a third camera 60° round the other way takes the limbs' error from 2.1° to 1.9°, and with the second camera
130° round, from 3.8° to 2.0°.

Where to put the cameras: about 60° to 90° apart around the person, both at about chest height, two or three meters
away, each seeing the whole body and the face: the tracker finds a person by their face, so a camera whose view of the face
is hidden (by a raised arm, say, as in the bench's Wave seen from 70° round) finds no one until it sees it again. The depth of a point is best known where its two rays cross near a right angle, so a
camera straight behind the first one adds little depth (its rays run nearly along the first one's); a camera further
round than side-on works, its left and right put right (above). A camera can be moved: when the calibration stops
fitting what the cameras see for a second or so, it is made again from the next moments, and the status says so; the
old one stays in use until the new one is found, so the other camera doesn't vanish from the 3D view meanwhile. Don't
move one while recording. A calibration found later replaces the one in use only when at least as
many points fit it, so the other camera doesn't jump about between nearly equal fits. The status counts how often the
calibration was redone, and why the last time (the views stopped agreeing, or another person was picked to calibrate
on), and how often it was replaced.

Of two cameras, the one whose name in the room comes first calibrates for both: it sends each calibration it takes to
the other, and again every 5 s, and the other uses it reversed (`reversedRig` in `rig-reverse.ts`) instead of its own,
so both devices see the cameras in the same places and give the same depth. The status says when the calibration came
from the other camera.

A take recorded in a room keeps, beside each other camera's frames, what happened live with its calibration
(`TakeOther.live`, `LiveEvent` in `packages/motion/src/take-live.ts`, kept by `motion/peer-record.ts`): each
calibration used (in use at the start, found, kept from before, put by hand, or sent by the other camera) and each
one turned down, each time it was redone and why, each pause of over 250 ms between the other camera's views, and at
every moment kept for calibrating how well the calibration fits, the offset between the cameras' frames, how old the
other camera's newest view was, and how far past it the frame's moment was. Recording on every camera gives each side's account. Replayed, the lab charts it under the timeline (`motion/live-chart.ts`): the fit in green and the lag behind the
other camera's views in orange, a tick where a calibration was taken (blue), turned down (grey) or redone (red), and a
red band over each pause; pressing on it scrubs the take.

If the room drops or can't be reached, the lab joins it again after 1 s, then twice as long each time up to 15 s, until
it is back or Leave is pressed (`RoomSync`); the calibrations with the other cameras are kept meanwhile, so depth
comes back as soon as their views do.

Each device keeps its camera's name in rooms and each calibration it made with another camera, in its own storage
(`rig-store.ts`), by room and by the other camera's name. Joining the same room again, with the same cameras, gives
depth at once from the calibration kept, and the status says so; calibrating goes on meanwhile and its first result
replaces it. If a camera moved since, the kept calibration stops fitting what the cameras see and is dropped, as when a
camera moves (above).

The 3D view draws each camera where the calibration thinks it stands, as a frustum of its field of view: this one at
the origin, each other calibrated one where its rig puts it (`placeOf` in `packages/motion/src/camera-place.ts`), on a
replayed take as well as live. When the guess looks wrong, tap a camera to correct it: handles move and turn another
camera, and the orange knob on a frustum's edge widens or narrows its field of view (this camera's too). When the drag
ends, depth is met again from where it was put (`rigAt`, `correctedRigs`): live, the camera keeps the corrected rig
while calibrating goes on, until a camera moves or calibrating starts afresh; replayed, the take is solved again with
it, until another take is opened. **Fit from here** then fits the picked camera again starting from where it was put,
its field of view kept (`refinedRig` in `two-view-take.ts`, `from` in `CalibrateOptions`), so a rough correction is made
exact; with this camera picked, every other camera is fitted again. On a simulated take a camera put 40 cm off and
turned 12° is fitted back to within 5 cm. Tap the camera again to put the handles away.

Details shows how much of each part of the body (head, arms, legs, feet) got its depth from more than one camera, for
the frame live and over the take replayed (`metShare`, `metCoverage` in `two-view-coverage.ts`); the rest is one
camera's guess. On the bench's two-camera Squat it is the head 100%, arms 73%, legs 68% and feet 37%.
