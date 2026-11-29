# mannequin.glb

The v17 plain human mannequin, generated for this project and refined in Blender.
The motion bench loads this neutral, unanimated GLB and supplies its poses.

- 24,786 triangles and 60 bones, including jaw, eyes, forearm twist bones and three bones per finger.
- 51 facial morphs, four tongue morphs, dental arches, gums and mouth cavity.
- Revised arm and leg proportions, hip transitions and local shoulder/thumb weights.
- Nine body corrective morphs for hip flexion, seated support and abdominal compression.
  The v17 hip shapes restore upper-thigh and gluteal fullness lost in v16 smoothing.
- Linear skinning; retain both sets of joint indices and weights where present.

Bone names and hierarchy are retained. Rest transforms and inverse bind matrices have changed
from earlier assets: derive retargeting proportions from this file. glTF uses metres and Y up.

Source: `assets/rigged_v17/mannequin.glb` in the mannequin project.
SHA-256: `b2d0217d49baeea36338843f162a18472003ef82b0353316c8d7da2f82770b58`.

## Corrective morphs and runtime limits

Blender drivers do not execute in glTF. `mannequin.correctives.json` records the nine body
morph expressions and their intermediate properties for consumer integration. Its angles use
Blender LOCAL_SPACE delta Euler X in radians; engine rotations must first be converted to
those rest-relative conventions. `seatedSupport` is a manual 0–1 control.

The bench evaluates these drivers each frame (`correctives.ts`, `corrective-shapes.ts`): it reads each
bone's turn from rest as Blender's LOCAL_SPACE Euler X and sets the shapes' weights. `seatedSupport` stays 0
unless a caller sets it.
Facial/tongue driver relationships likewise require consumer evaluation or baked animation.

## Asset verification

One active scene, 60 skin joints, no animation clips, and all nine documented body targets
are present. Blender export/reimport checks measured maximum surface deviations below
0.13 mm for neutral, deep hip flexion and curled poses with corrective weights baked.
The Blender source retains 21 review scenes and 18 pose/stress positions; those review
scenes and clips are not included in this neutral runtime asset.
