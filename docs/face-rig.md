# Face animation: what the tracker gives, and what a character needs

The motion lab tracks the face of the person being recorded (Settings, **Face**). It drives any character whose face
follows the conventions below, so a new mannequin only has to be modelled to them: no code changes are needed.

The mannequin in the repo (v17) already does: its skin has all 51 shapes MediaPipe gives, the tongue has `tongueOut`,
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

- **52 expression weights**, 0 to 1, by ARKit's names (`FACE_SHAPES` in `packages/motion/src/face.ts`). These are the
  names most face rigs, Blender add-ons, Unreal, Unity and iPhone face capture use. MediaPipe gives every one but
  `tongueOut`, which stays 0. `cheekPuff` and `jawForward` are weak.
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

- Each shape should be the full movement at 1. The weights are set as they come, and a shape at 1 should look like the
  strongest version of the expression a person makes.
- The teeth, tongue, eyelashes and eyebrows, if they are separate meshes, need the same shape on each mesh that should
  move with it, under the same name. For example, the lower teeth need `jawOpen`. The lab sets every target with that
  name on every mesh.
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
- Shape keys driven by Blender drivers lose the drivers in glTF. The lab drives the ARKit names itself, so they need
  none.

## What exports carry

- **glTF** (`gltf.ts`): a `head` joint under the neck, turned as the face was, and a placeholder `face` mesh hung from
  it, with all 52 targets named in `extras.targetNames` and their weights animated each frame (`gltf-face.ts`). To put
  them on a rigged face in Blender, transfer the shape key animation by name. The validator finds no errors or warnings.
- **BVH** carries the `head` joint, but BVH has no expressions.
