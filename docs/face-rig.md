# Face animation: what the tracker gives, and what a character needs

The motion lab tracks the face of the person being recorded (Settings, **Face**). It drives any character whose face
follows the conventions below, so a new mannequin only has to be modelled to them: no code changes are needed.

The bundled v17-based mannequin has all 51 MediaPipe shapes on its skin and `tongueOut` on the tongue,
and it has `jaw`, `eye.L` and `eye.R` bones with the lower teeth, gums and tongue on the jaw and the eyeballs on the eye
bones. Posed in the lab, `jawOpen` opens the mouth with the teeth and tongue following, the eyes look where the look
weights say, `eyeBlinkLeft` closes its left eye, and the head turns with the face.

Open the [Motion bench face rig check](https://animaticml.github.io/canvas-ir/face-check.html) to pose the mannequin
without camera permission. Start with **Neutral**, then open the jaw and blink each eye separately. The panel shows
the bound targets, their applied weights and the jaw bone's rotation. Load another compatible GLB to check its
bindings. Unbound controls show **Missing**.

## What comes from the camera

MediaPipe's face landmarker, run on a square cut around the head where the body tracker found it, scaled up
(`playground/src/motion/face-tracker.ts`). It runs only while the face is big enough to be read: from 56 px ear to ear
in the camera's image, until it shrinks below 44 px, about 2.5 m from a 720p camera. Each frame it gives:

- **51 tracked expression weights**, 0 to 1. CanvasIR exposes 52 ARKit channels (`FACE_SHAPES` in
  `packages/motion/src/face.ts`). The live adapter sets `tongueOut` to 0 because MediaPipe supplies no value for it.
  An authored or synthetic pose can set it. `cheekPuff` and `jawForward` are weak in live tracking.
- **The head's turn**, from the face's points: more exact than the body tracker's ears and nose. It turns the
  character's `head` bone.
- **Where the eyes look**, as eight of the weights (`eyeLookIn`, `eyeLookOut`, `eyeLookUp`, `eyeLookDown`, each Left
  and Right).

"Left" is always the person's own left, and the character's own left (+X in glTF when the character faces +Z). On a
photo with one eye covered, `eyeBlinkLeft` rose for the person's left eye, as ARKit names it.

The weights are smoothed only lightly, so a blink still comes through in two frames (`face-solve.ts`). They are kept
in each take (`Frame.face`), so a take recorded with the face can be replayed and exported again. Only the first
person's face is tracked.

## What the character needs

The body rig stays as it is. For the face, the character needs any of the following. The lab uses whatever it finds,
and Details (with Face on) says what that is, for example "14 of the 52 shapes; bones jaw, eye.L, eye.R".

### 1. Shape keys named as ARKit's (the main part)

Shape keys (glTF morph targets) on the head mesh, named exactly as in `FACE_SHAPES`, for example `jawOpen`,
`eyeBlinkLeft` or `mouthSmileRight`. Case doesn't matter, and a prefix before `.`, `_` or `:` is allowed (`Face.jawOpen`).

- Each shape should show its full authored deformation at weight 1. The lab applies incoming weights directly by
  default. A rig can opt into the jaw-dependent weights described below.
- On separate meshes, use the same target name for any part of the expression authored as a morph. The lab applies
  that channel to every matching target. A morph-only rig can give the lower teeth a `jawOpen` target. The bundled
  mannequin opens its lower teeth, lower gums and tongue with the `jaw` bone. On those parts a full `jawOpen` target
  would add a second opening, so the mannequin puts that target only on the skin.
- The names must not clash with the corrective shapes the body already uses.

What to make first, if not all 52 at once:

| Order | Shapes                                                                                                                                             | Why                                                       |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1     | `jawOpen`, `eyeBlinkLeft`, `eyeBlinkRight`                                                                                                         | Speaking and blinking: the most visible, and tracked best |
| 2     | `mouthSmileLeft/Right`, `mouthFrownLeft/Right`, `browInnerUp`, `browDownLeft/Right`, `browOuterUpLeft/Right`                                       | The main expressions                                      |
| 3     | `mouthPucker`, `mouthFunnel`, `mouthClose`, `mouthStretchLeft/Right`, `mouthPressLeft/Right`, `mouthLowerDownLeft/Right`, `mouthUpperUpLeft/Right` | Lip shapes for speech                                     |
| 4     | `eyeWideLeft/Right`, `eyeSquintLeft/Right`, `cheekSquintLeft/Right`, `noseSneerLeft/Right`                                                         | Around the eyes and nose                                  |
| 5     | The rest (`jawLeft/Right/Forward`, `mouthLeft/Right`, `mouthRoll*`, `mouthShrug*`, `mouthDimple*`, `cheekPuff`, `tongueOut`)                       | Finer detail, weaker in tracking                          |

### 2. Bones (optional)

Bones must hang from the `head` bone (directly or through other bones). How they point inside the file doesn't
matter: the lab turns them in the character's own rest space (y up, facing +Z).

- `head`: already there; it is turned by the face's turn when the face is seen, and otherwise follows the neck as before.
- `jaw`: its head (pivot) at the jaw's hinge, below and in front of the ears. It turns with `jawOpen`, as far as the
  `jawOpen` shape opens the mouth (measured from the shape when the character loads, `jaw-angle.ts`; 22° without
  one). Weight the lower teeth, lower gums and tongue to it, and let the `jawOpen` shape open the lips and chin. If the
  skin is also weighted to the jaw, the mouth opens twice.
- `eye.L` and `eye.R`: their heads (pivots) at the middle of each eyeball, with the eyeballs weighted to them. They
  turn by up to 30° across and 25° up and down, from the eight look weights. `eyeLook…` shape keys on the skin (for
  the eyelids following the eyes) are set as well, and both can be used.

### 3. Rest pose and export

- The rest pose faces +Z in glTF (−Y in Blender), with the face neutral: mouth closed, eyes open looking straight ahead.
- From Blender, export glTF 2.0 (.glb) with **Shape Keys** on. Shape key normals are optional; keep sparse accessors
  on so the file stays small, since most shapes move only the face. The exporter writes the shape key names into the
  mesh's `extras.targetNames`, which is where they are read from.
- Blender driver expressions do not survive glTF export. The lab binds ARKit names itself. Any additional
  relationship that the asset relies on needs a representation in the exported rig.

### 4. Bundled mannequin jaw controls

The mannequin stores its authored settings in the `jaw` node's `extras.faceControls`. The Blender rig is the
authoring source. CanvasIR reads these values when it loads the asset, including when the GLB is uploaded to the
diagnostic page.

| Field                       | How CanvasIR applies it                                                                                                                                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slideLeft`, `slideForward` | Add `slideLeft × (jawLeft − jawRight) + slideForward × jawForward` to the jaw's rest position. Both vectors use the jaw parent's local axes in metres. The bundled rig moves 8 mm sideways and 6 mm forward at full weight. |
| `mouthCloseWithJawOpen`     | If true, apply `mouthClose × jawOpen` to the lip morph. This models closing the lips while the jaw is open. It has no effect on an already closed jaw.                                                                      |
| `tongueFullAt`              | Scale `tongueOut` by `min(jawOpen / tongueFullAt, 1)`. The mannequin reaches the requested tongue weight at `jawOpen = 0.5`.                                                                                                |

Compatible GLBs without these fields retain direct morph weights. The other three tongue morphs in the bundled file
are Blender authoring controls outside the ARKit channel list. Live MediaPipe tracking still supplies no tongue
protrusion signal.

## What exports carry

- **glTF** (`gltf.ts`): a `head` joint under the neck, turned as the face was, and a placeholder `face` mesh hung from
  it, with all 52 targets named in `extras.targetNames` and their input weights animated each frame (`gltf-face.ts`).
  For the authored Blender mannequin, transfer these channels by name to its face controls so its drivers still apply.
  A direct transfer to shape keys suits a morph-only rig. The take does not contain the character's jaw and eye posing.
- **BVH** carries the `head` joint, but BVH has no expressions.
