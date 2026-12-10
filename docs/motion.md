# Motion

`@canvas-ir/motion` turns what a camera sees of a person into movements an application can use, without each game, animation tool or interface having to read raw tracking data or rebuild motion control for every character and setup. The playground's **Motion lab** (`motion.html`) is where it is tried, measured and tuned.

The aim is a reusable foundation for the whole range of motion input:

- forgiving interface gestures: point, click, grab, move, rotate, scale;
- skill-based gameplay, such as couching a lance and bracing in a joust;
- expressive capture for animation and film, and posing 3D models.

It is meant to work with these camera setups:

- a desktop webcam showing the face, the upper body or all of a person;
- a phone on a stand;
- a selfie camera held in the hand;
- a phone's rear camera on another person, a hand, or a table.

Across those, it has to cope with different angles and distances, parts out of view, different body proportions, and contact with floors and tables.

It is built in layers, each usable on its own, and it depends on no engine. The lab draws with Babylon.js and CanvasIR, but the package is plain math.

## Layers

1. **Landmarks** (`landmarks.ts`). Trackers report points by name: MediaPipe's 33 body landmarks and 21 per hand. Another tracker maps its points onto these names.
2. **Takes** (`take.ts`). A take is everything a tracker reported over a stretch of time, frame by frame, plus the camera it came from (image size, facing, field of view, mirroring) and the setup. It saves to compact JSON, with the video as a file beside it.
   - A take also keeps small pictures of the camera (320 px JPEGs, four a second), so it can be judged without its video: by a person scrubbing it, or by a model that looks at the pictures.
   - **Labels** say what was being done from a moment on, by the person (typed while recording) or by a watcher. **Marks** are boxes, lines, arrows and notes drawn on the picture over a stretch of time, in image units. A watcher, person or model, uses them to show what a movement was meant to be, beside what the solver measured. Takes are what experiments run on: recorded once, then replayed through the solver as it changes and compared. That way a change is judged on the same movements every time.
3. **Setups** (`setups.ts`). A setup describes the camera arrangement: whether the camera moves, what is usually in view, whether a person is likely seated or standing, and what the ground is (floor, table or nothing).
   - The presets are desk webcam, phone on a stand, handheld selfie, and rear camera on a person, a hand or a table.
   - The solver uses the setup to decide what a part out of view is most likely doing. At a desk, legs are assumed seated.
4. **Skeleton** (`skeleton.ts`). A small fixed skeleton defines the joints, the bones between them, a rest pose and the proportions.
   - Body space is meters from the middle of the hips: y up, z toward the camera, x to the camera's right.
5. **Solve** (`solve.ts`). The `Solver` fits each frame to the skeleton:
   - It filters the landmarks with a One Euro filter whose two knobs trade steadiness against lag.
   - It learns this person's proportions as the take goes, from the median length of each bone seen clearly.
   - It rebuilds the body by forward kinematics, so bones keep their length from frame to frame.
   - It holds a part that goes out of sight where it was for a moment, then eases it to where the setup says it likely is. Every joint is marked seen, held or assumed, with a confidence.
   - It places the body in front of the camera. A small least-squares solve finds the translation that lays the metric body over where the image saw it.
   - It gives every bone's orientation, its rotation from the rest pose, and its rotation relative to its parent. A character is driven from these.
   - It hangs each hand's 21 points from the wrist at the person's hand size, with a pinch measure and a curl per finger.
   - It takes depth from the image. MediaPipe's 3D points are good across the image and poor toward the camera, so each seen bone of the torso, arms and legs is laid from where the image saw its near end (at the depth the body was placed) to the ray through where it saw its far end, at the bone's known length. The tracker's depth only chooses between the two places that fit, and counts for more where the bone lies across the image, since there length says little about depth. On the bench, with the knee fix below, this cut the mean error by 1 to 8° in most runs (Squat at a phone on a stand, 40° to 32°).
   - A knee bends only one way, so a leg measured a little past straight is taken as straight instead of as bent backwards, which had turned the whole leg half round.
   - On a floor (the setups with one, standing), a foot whose ankle is as low as the lower of the two is planted: it lies flat, as in the rest pose, turned the way its heel-to-toe line was seen. MediaPipe's feet point steeply down at the camera, so on the bench the feet at a phone on a stand went from 23 to 36° off to 3 to 9°, and the mean of those runs by 2 to 3°. A heel raised off the floor is flattened too while its ankle stays low.
   - **Level with the floor** (`level.ts`). A phone tilted on its stand sees the person tilted. MediaPipe's own 3D points stay upright however the camera leans (on the bench a camera tilted 12° up scores as a level one), but where the body stands is worked out from the image, in the camera's tilted frame, so without knowing the tilt the person is placed off the floor and drifts as they move nearer or further. Where the take's camera says which way is up (`CameraInfo.up`, from the phone's motion sensor while recording; a laptop has none and is taken as level), the image's rays are turned level before the body is placed. On a simulated Squat from a camera tilted 15°, this puts the body within 2 cm of where it stood instead of 60 cm off.
   - **Feet that stay put** (`foot-lock.ts`, `leg-reach.ts`, on with the floor; `lockFeet: false` turns it off). Where the body stands comes from the image and wanders a few millimeters a frame, and the legs shake about the hips, so a planted foot slid. A foot is planted while it is the lower of the two (kept until the other is 2 cm lower), or both are while within a centimeter of each other. Each planted foot is held where it was put down: the body is moved to keep the planted feet there on average, and each leg is turned (two-bone, the knee bent the way it was, or the way the foot points when straight) to reach its own. What is held leaks back toward where the image puts it over about five seconds and is never more than 8 cm from it, so a foot that really slides is let go. On the bench at a phone on a stand, the lower foot moved 12 to 21 mm a frame before and 2 to 6 mm after (Reach and pinch 20.5 to 2.3, Out of frame 16.8 to 2.4, Wave 12.4 to 5.5), with the bones' angles unchanged; on the synthetic takes the legs' angles are up to 1° further off, the price of holding the feet. The scripted squat and joust slide their feet themselves, so they gain less.
   - **Hands on things, nothing through them** (`contact.ts`, `hit-body.ts`, `world-objects.ts`, `arm-reach.ts`; the `world` option, empty by default, and `Solver.world`, which can change between frames). The body is about 20 capsules for touching: one along each limb bone, across the hips and shoulders, the trunk, the head, hands and feet, each as thick as a share of the person's torso. The character's mesh is not used: it is another person's shape and far too many triangles. Objects are boxes and balls where the person stands. A hand that comes to rest within 5 cm of a surface, slower than 0.6 m/s, is laid on it and held there until it is seen 8 cm off; the held place leaks toward where the image puts it along the surface (most of the way in 0.7 s), and the wrist is moved along the surface's normal each frame so the hand, turned as the hand tracker sees it, just lies on it. A hand seen inside an object is put back out, and the hips are moved out of anything the hips or thighs are seen in. The arm is then turned (two-bone, like the legs) to reach the hand. On the scripted "hands on a table" take (`test/table-take.ts`, the table put where the real hands rest), with a noisier tracker (3 cm on its 3D points) the hands' skin was 1.8 to 2.8 cm off the table before and 0 to 0.6 cm after, the wrists 0.9 to 1.9 cm closer to the truth while resting, and frames with a hand more than a centimeter into the table went from 1 to 20 a take to none. With the bench's usual noise the hands were already within half a centimeter and the wrists move by under 3 mm either way.
   - **Balance** (`balance.ts`, `lean.ts`; the `balance` option and **Keep the body balanced over its feet** in the lab, off by default). The centre of mass comes from each body part's usual share of an adult's mass. Where a body standing still on the floor has it more than 4 cm from a fifth of the way from the ankles to the toes, the upper body is turned about the hips, by at most 15°, to bring it back; a body whose centre moves faster than 0.4 m/s is left alone. On MediaPipe's tracking of the mannequin at the phone on a stand, where the tracker leaned the torso 16° toward the camera in Wave, it took the mean error from 19.3° to 14.3° (the spine from 16.1° to 4.9°, the neck from 21.7° to 9.6°); Squat stayed at 28.6°. On the synthetic takes it changes nothing, except the scripted squat, which sits its weight over the heels where no one could, and comes out about 3° worse. It stays off until real takes say whether it helps.
   - The twist of each limb comes from its hinge (elbow or knee). When the limb is straight, the twist comes from the knuckles' line if the hand was seen, or from the chest otherwise.
   - It can apply a **learned correction** (`correct.ts`, the `correction` option) to MediaPipe's 3D points before anything else. See below.
6. **Compare** (`compare.ts`). Measures for judging a solve:
   - the angle between two takes' bones, frame by frame;
   - how much each joint shakes (mean acceleration while seen);
   - the share of frames each part was seen;
   - the lag between two takes.
7. **Retarget** (`retarget.ts`). Drives a rigged character from the body. A rig is its bones' rest placement in its own world; a map says which character bones each body bone turns, where the body's joints are on the character, and its finger bones.
   - Each mapped bone's rest frame is measured the way the solver measures the body's, so a character in a T, an A or any rest pose takes the same turn: world_new = frame_now · frame_rest⁻¹ · world_rest, made local to its parent.
   - Nothing in it knows an engine. The lab's Babylon adapter (`motion/character.ts`) reads a glTF's skeleton into a rig and sets the rotations it gives.
8. **Synthetic takes** (`synthetic.ts`). Scripted movements of a known body, seen through a pinhole camera with tracker-like noise, misses and parts leaving the frame. The truth is known for them, so the tests hold the solver to it. They are test fixtures and stay out of the lab.
   - The scripts are Wave, Reach and pinch, Joust, Squat, and Out of frame.

## The lab

- **Left: what the tracker found.** The camera, or the replayed take's video (or its pictures, when there is no video), with the landmarks drawn over it in CanvasIR, and the take's labels and marks in force. Points the tracker was unsure of are drawn faint red, and the hands are drawn in their side's color.
- **Middle: the character.** A rigged robot (RobotExpressive, CC0, by Quaternius) driven by the solved body through retargeting, scaled to the person, its head shrunk so it doesn't hide the arms.
  - **Rods** shows the solved body itself as plain rods and balls instead, and **Both** shows the two together. Blue is the left side, red the right. A rod is solid where seen, amber where held, and faint grey where assumed.
  - It stands where the solver placed it relative to the camera, which is drawn as a small frustum of its field of view, with any other cameras in a room where they were calibrated to stand (they can be dragged to correct them; see `docs/rooms.md`). The floor is under its feet, or where its stance says.
  - The views are **Orbit**, **Behind**, **Side** and **As the camera sees**. The last uses the camera's own field of view, so the mannequin should lie over the image.
  - A compared take is drawn as a violet ghost.
  - **Face** (Settings, Face): the first person's expressions (52 weights by ARKit's names), the head's turn and where the eyes look, from the same camera, while the face is at least 56 px ear to ear (about 2.5 m from a 720p camera). The face tracker runs on a square cut around the head, scaled up, so it reads faces much smaller than it could find in the whole image. The face is outlined in yellow over the camera, kept in takes, drives the character's face where it has one, and exports to glTF. What a character needs for it, and what the tracker gives, is in `docs/face-rig.md`.
  - **Objects** (Settings, Objects; off by default): real objects in the camera's image, found by MediaPipe's object detector (EfficientDet-Lite0, Apache 2.0, the 80 kinds of the COCO set), boxed in orange with their names, and kept in takes (`Frame.objects`, `objects.ts`). **Only** limits the kinds looked for ("dining table, cup", as the detector names them; empty for all). **Only near the hands** keeps just the objects within a little of the person's wrists or hands, so a cluttered room gives only what is being touched. Clicking an object's box on the image stops seeing it (that kind, about there) until **Show ignored**. A box gives no distance, so tables are found by touch (`surfaces.ts`): a hand that rests still for 0.3 s inside the box of a table, desk, bench, bed or couch puts the table's top where the hand's underside is, as wide as the box at that distance, and from then on it is one of the world's objects that hands are laid on and kept out of (see Hands on things above), until the detector stops seeing it. On the noisy table take with the table boxed as a detector would, the hands' skin went from 1.8 to 2.8 cm off the table to 1.0 to 1.7 cm, the wrists 0.3 to 2.1 cm closer to the truth, and no hand went through it; with the usual noise it changes things by under 3 mm.
  - **Several people** (Settings, People: up to 2 or 3). The pose tracker then looks for that many people in each image, and `People` (`people.ts`) keeps each the same person from frame to frame by where their shoulders and hips are in the image, nearest first, so two people crossing keep their own; each hand goes to the person whose wrist it is at. Someone out of sight is kept for 1.5 s, and whoever turns up after that is someone new. The first person seen stays first: the take is of them, and they are the one two cameras are calibrated on. Everyone else is kept in each frame of the take by their id (`Frame.people`, saved and shared in a room with the rest of the frame), solved on their own (`solvePeople` in `solve-people.ts`), drawn as a mannequin of their own colour live and replayed (`motion/crowd.ts`), and outlined in blue over the camera. With other cameras in the take, each other person is matched with whoever they are in each other camera (`matchPeople` in `two-view-people.ts`): the pair whose rays through the middle of the body pass nearest, over the moments both cameras see them, within 20 cm on average, each person used once. Their depth then comes from every camera that saw them, with the cameras as calibrated on the first person, so nobody else needs to calibrate. Live in a room the same matching runs frame by frame (see `docs/rooms.md`). Each camera's first person is whoever it saw first, so two cameras may each see someone different first. Before calibrating, the cameras therefore agree on who to calibrate on (`agree.ts`): the other camera's person whose bends at the elbows, knees, shoulders and hips follow this camera's first person's most closely, which needs no calibration because the tracker's body points are the body's own whichever way the camera looks. Left and right are compared as pairs, smaller first, since a camera may take one side for the other. Someone else is chosen over the other camera's own first person only when their bends differ less by a clear margin (under 0.7 times), after 10 moments. On the simulated three-person take with the second camera seeing someone else first, the others were solved 60 cm off without this and within 5 cm with it. Replayed, the other cameras' frames are reordered so their first person is the take's own (`agreedTake`); live, each camera keeps agreeing as it goes and calibrates afresh if who it agrees on changes. The 3D view turned around the body looks at the middle of everyone and stands back far enough to show them all (`motion/framing.ts`): live, it moves when someone comes or goes; replayed, it frames where each person was on average over the take. On a simulated take of three people seen by two cameras, with the second camera finding them in the other order, both were matched, and their hips solved within 2 cm of where they stood instead of 60 cm from one camera. Looking for more people is slower, so one stays the default. On the bench's mannequin MediaPipe finds the second figure only at a lower detection confidence than its default; real people are found more readily.
- **Right: what the solver knows.**
  - each part's source;
  - the estimated height and distance;
  - pinch and curl for each hand;
  - a selected joint's place and rotation (click it on the mannequin or the image);
  - over the take: how much was seen and how much the wrists shake;
  - against a compared take: the lag and the bones that differ most.
- **Bottom: the timeline**, drawn with CanvasIR components. It has a **Doing** lane for the labels, and a lane per part showing frame by frame whether it was seen, held or assumed. Drag to scrub, space to play or pause, and the arrow keys to step a frame.
- **Recording.** Choose **Camera, front** or **Camera, rear**, press **Record**, then **Stop**. The take opens for replay with its video.
  - While recording, type what you are doing under the character and press Enter. The label starts at that moment and lasts until the next one. Labels can be added the same way while replaying, and removed from the list on the right.
  - **Save take** downloads the JSON and the video. **Open take…** takes both back.
- **Settings.** The setup, the person's height, the smoothing (**still** and **speed**) and how long a missed part is **hold**-ed all solve the take again as they change.
  - **Compare** sets the take against itself unsmoothed, to see what the smoothing costs, or against another saved take.

MediaPipe's pose (full) and hand models run in the browser. The build fetches them once, checks their checksums and serves them beside the page, so the camera page needs only its own origin.

## Exporting

A solved take exports as an animation (Settings, Export BVH or Export glTF), for Blender, Maya, MotionBuilder, Unity,
Unreal or Godot. `clipOf` in `packages/motion/src/clip.ts` turns the solved bodies into a clip at a steady 30 frames a
second: one joint per bone of the skeleton, its offsets from the person's rest pose (standing, facing +z, arms out to
the sides), each joint's rotation relative to its parent, and the hips' place, x and z from where the take began and y
their height over the floor. `toBvh` (`bvh.ts`) writes it as BVH, in centimeters, each joint turning Z, then X, then
Y; three.js's BVH loader plays it back to the clip's own joint places within a hundredth of a millimeter. `toGltf`
(`gltf.ts`) writes one self-contained .gltf, in meters, with a skin over the joints so tools build an armature from it;
the Khronos validator finds no errors or warnings in it. Each finger and the thumb export as three joints under the hand (`leftIndex1` to `leftIndex3` and so on, `clip-fingers.ts`): their rest is an open hand at the person's hand size, and each frame turns them the way the solved hand's points run, so played back they point within 2° of it; a hand that wasn't seen keeps its fingers as at rest. A take of several people exports everyone: glTF as one file with a skeleton each, all in one animation (`toGltfCast`), BVH as a file each (`-person-2`, `-person-3`…); every clip's hips are from where the take's own person began (`clipOf`'s `from`), so they stand where they did relative to one another.

## Scenes

Settings, Save scene writes the lab's scene as a [World file](world-document.md) in the `canvas-ir.motion-scene@1`
profile (`src/motion/scene-file.ts`): the character shown (the mannequin or the robot) as a `character` element whose
resource is its model, a `motion` child whose resource is the open take, and a `face` child when Face is on. The take is
saved beside the scene, and the scene names it with its media type and the SHA-256 digest of its content. Open scene
takes the scene with its take (and its video, if any), checks the take against the digest, and refuses one that differs
or is missing; then it replays the take on that character, at the saved height, with the face as saved.
`fixtures/motion-scene.world` is an example.

## The bench

`motion-bench.html` tests the whole chain against a known truth. A rigged human model (the mannequin in `playground/src/motion`, or another opened from a file) is posed by each scripted movement through retargeting, rendered through the camera of a setup (desk webcam, phone on a stand, selfie), and every rendered frame goes through MediaPipe and the solver.

- **The truth is what was rendered.** The character's joints are measured the way the solver measures a body, so the score doesn't depend on how well the character matched the script. How far the character was from the script is shown too, as the bench's own error.
- **The score** is the angle between each solved bone and the true one, where the bone's end was seen and over every frame, with the share of frames each part was seen. **Run all** gives the table for every movement under every camera.
- **The replay** follows each run: frame by frame, what the camera saw with what MediaPipe found drawn over it, beside the mannequin re-animated from the solved body and, see-through in amber, the mannequin as the movement played it, both at the played body's size so only the pose differs; the height the solver guessed is given in words (on the bench it guesses about 10% short). **Front**, **Side** and **Apart** set the view; the bar under them scrubs, and the line beside it says how far off the bones are at that frame and which is worst.
- Each run is a take, with pictures, that can be saved and opened in the lab.
- `?pose=heavy` runs MediaPipe's heavy pose model instead of the full one, if `pose_landmarker_heavy.task` is served beside the page (it isn't on the site: 30 MB). On the bench it did worse than the full model in 12 of 15 runs (Wave at a desk, 27° to 50°), so the full model stays.
- Budgets hold for the whole run in its fixed order; a single movement run alone can come out a little differently.
- **In CI**, `bun run --cwd packages/playground bench` runs every movement under the desk, phone and selfie cameras at 5 frames a second, with the trackers on the CPU and fresh for each run so results repeat exactly. Each run is held to its budget in `bench/budgets.json` (with 2° of slack): worse fails, clearly better says to tighten the budget with `--update`. All fifteen take about a minute.
- **Tilted**: each movement seen by the phone stand's camera tilted 12° up, its take saying which way is up as the phone's sensor would (`bench tilted`). Each line gives the error with the take's up ignored beside it; they come out within a degree, since the bench scores the bones' angles and the tracker's points are already upright. The tilt matters for where the body stands, and for depth from two cameras.
- **Two cameras**: each movement is also seen by the phone stand's camera and a second one 70° round the person, both
  tracked, and the take solved from both (`bench "two cameras"`, at 15 frames a second, as calibrating needs). Each
  line gives the one-camera error beside it. On the current solver two cameras do better in four of five movements
  (Squat 28.3° to 22.5°, Reach and pinch 15.1° to 11.1°, Out of frame 19.6° to 15.9°, Joust 19.0° to 16.4°); Wave
  moves only the arms, too little to calibrate from, so it stays at one camera's 19.1°. Most of what is left is the
  arms' twist, which two cameras don't see better.
  - **Left and right.** A tracker that sees the person from behind names their left as their right, so the second
    camera's view is read the other way round when its rays meet better that way (`two-view-sides.ts`). Calibrating
    decides this for the take as a whole (`CameraRig.swapped`), and a single moment is read against it only when it
    meets clearly better, at half the miss. Decided moment by moment, the seated mannequin seen 70° apart was read
    swapped in most frames, its hips turned 40° wrong: both ways meet about as well there.
  - **Field of view.** A field of view found by calibrating is kept only if the limbs come out clearly steadier and
    the points fit it about as well as the pinholes' own (no more than 3% fewer). A wrong one can steady the limbs by
    shrinking the scene: on Reach and pinch it found a view half again as wide, with the cameras 1.3 m apart for 2.6.

### The learned correction

Some of MediaPipe's errors repeat whenever a pose comes up: a raised forearm is reported pointing at the camera, the neck leans more than it does. The bench can show the tracker thousands of poses whose truth is known, so a small network learns them.

- **Data.** `bench/collect.ts` plays made-up movements (`randomScript`: each arm reaching somewhere new every second, the torso leaning and turning, and when standing, squats and lifted legs) on the mannequin under the desk, phone and selfie cameras, and writes each frame's MediaPipe landmarks beside the bone frames it was rendered in. 450 movements make about 14,000 frames, in about two hours on the CPU. The shipped weights learned from 900: 450 from before the movements stood and squatted, and 450 after.
- **Model.** `bench/train.py` (numpy only) fits a network with two hidden layers of 256. From the landmarks (3D, in the image, and how visible), it says how far to turn each of the tracker's bone directions. `correct.ts` runs it and moves the landmarks so each corrected bone points where the network says, keeping its length and carrying what hangs from it. Calibration, filtering and the solve run as before.
- **Applied** to the torso, neck, upper arms and thighs, and only where they were seen. On the scripted movements, correcting the forearms and shins did worse.
- **Results.** On movements it didn't train on (one seed in ten), the tracker's bones go from 25° to 14° off, and the thighs from 15° to 6°. On the scripted bench, which it never saw, the mean goes from 24.0° to 22.5° (with the feet planted, from 23.1° to 21.6°), better in 13 of the 15 runs (the jousts at the desk and in the selfie are about 1° worse). The neck goes from 15° to 8°, the thighs from 35° to 32°, the raised right arm from 43° to 41° and the squats from 38° to 35°. Learning from the standing movements didn't move the bench's mean, which the first weights, trained on seated ones only, had also brought to 22.5°, but on standing movements they were 22° off where these are 17°. Most of what is left is in parts out of view, which no correction of the points can reach.
- **Off by default.** It learned from one mannequin, so how far it carries to real people is for real takes to tell. In the lab, **Learned correction** turns it on for live tracking and takes. On the bench, `?correct` does the same. The weights are `playground/src/motion/correction.json` (580 KB), fetched only when used.

A plain clay mannequin with no clothes or texture tracks well: MediaPipe finds the body and both hands as long as the head is in view.

## Calibrating with a watcher

A take with pictures and labels can be checked by a multimodal model as well as a person. The model looks at the pictures, writes its own labels (`by: "watcher"`) and marks (a box round the hand that should be forward, an arrow for where the arm went), and sets them beside the solved body. Where the watcher and the solver disagree is what to fix next.

## What the tests hold

`packages/motion/test/solve.test.ts` runs every script through the solver against its truth:

- **Accuracy.** Bones that were seen come within a few degrees of the truth, smoothed or not.
- **Proportions.** They are learned within 3% for a person of 1.9 m when the defaults assume 1.72 m.
- **Fixed lengths.** Bones keep their length exactly, seen or not.
- **Parts out of frame.** A hand that leaves the frame is held, then assumed, then seen again when it returns. The legs at a desk are assumed seated.
- **Smoothing.** It removes at least two thirds of the shake for at most two frames of lag.
- **Placement.** The body is placed within 5 cm of where it stands. A noiseless frame comes out exact.
- **Hands.** A pinch and a fist are told from an open hand.

`packages/motion/test/retarget.test.ts` poses a rig twice the body's size, with every bone turned an odd way at rest, and checks each of its bones points the way the body's bone points.

## Next

1. **Real takes.** Record each setup, with poses, gestures, occlusions and table and floor contacts, and keep them as a regression set beside the synthetic ones.
2. **The torso at a desk.** A desk webcam rarely sees the hips, so leaning in and turning are not measured yet. They can come from the shoulders' depth and the head.
3. **Contacts.** Feet are planted and hands laid on known or found tables; still to do: other surfaces found from feet and seats, and holding (a hand that loses its tracker following the object it holds). Limiting each point's acceleration to what muscles could do was tried and left out: on the bench and synthetic takes it changed the error by under 0.2°, since the 1€ filter already smooths the shake and the bench's errors are lasting biases, not jumps.
4. **More characters.** A human rig and a Kenney one beside the robot, then a knight and a horse.
5. **Actions.** Point, click, grab, move, rotate and scale, plus gameplay actions, each with a profile from forgiving to strict. The hand code on the board in 3D (`hands.ts`) becomes one of these.
6. **Calibration.** True scale from a known height or the iris (as the head tracking in `face.ts` does), and the camera's field of view measured instead of assumed.
7. **Latency.** Measure end to end, and add a short prediction tuned per action.
