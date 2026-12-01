// A clip (clip.ts) as BVH, the motion-capture format most animation tools read (Blender, Maya, MotionBuilder, Unity
// and Unreal through them). Centimeters, y up, the person facing +z; each joint turns Z, then X, then Y, as most BVH
// files do. Joint names are the skeleton's bones, capitalized: Hips, Spine, Chest, Neck, LeftUpperArm and so on.
import type { Clip, ClipJoint } from "./clip";
import type { Quat, Vec3 } from "./vec";

const CENTIMETERS = 100;

const DEG = 180 / Math.PI;

const nameOf = (joint: ClipJoint): string =>
  joint.bone.charAt(0).toUpperCase() + joint.bone.slice(1);

const numbers = (values: readonly number[]): string =>
  values.map((value) => value.toFixed(4)).join(" ");

const offsetLine = (pad: string, offset: Vec3): string =>
  `${pad}OFFSET ${numbers([offset.x * CENTIMETERS, offset.y * CENTIMETERS, offset.z * CENTIMETERS])}`;

/**
 * A rotation as the angles that make it turning about Z, then X, then Y (R = Rz Rx Ry), in degrees, in that order.
 * Near X at ±90° the split between Z and Y is a free choice, and Y is taken as 0.
 */
export const zxyOf = (quat: Quat): [number, number, number] => {
  const { x, y, z, w } = quat;
  const m21 = 2 * (y * z + w * x);
  const xAngle = Math.asin(Math.max(-1, Math.min(1, m21)));
  if (Math.abs(m21) > 1 - 1e-9) {
    return [Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z)) * DEG, xAngle * DEG, 0];
  }
  const zAngle = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (x * x + z * z));
  const yAngle = Math.atan2(-2 * (x * z - w * y), 1 - 2 * (x * x + y * y));
  return [zAngle * DEG, xAngle * DEG, yAngle * DEG];
};

/** The hierarchy, each joint written with its children inside it. */
const hierarchy = (clip: Clip, index: number, depth: number): string[] => {
  const joint = clip.joints[index];
  if (!joint) {
    return [];
  }
  const pad = "  ".repeat(depth);
  const root = joint.parent < 0;
  const channels = root
    ? "CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation"
    : "CHANNELS 3 Zrotation Xrotation Yrotation";
  const children = clip.joints.flatMap((child, k) => (child.parent === index ? [k] : []));
  return [
    `${pad}${root ? "ROOT" : "JOINT"} ${nameOf(joint)}`,
    `${pad}{`,
    offsetLine(`${pad}  `, joint.offset),
    `${pad}  ${channels}`,
    ...children.flatMap((child) => hierarchy(clip, child, depth + 1)),
    ...(joint.end
      ? [`${pad}  End Site`, `${pad}  {`, offsetLine(`${pad}    `, joint.end), `${pad}  }`]
      : []),
    `${pad}}`,
  ];
};

/** The clip as the text of a .bvh file. */
export const toBvh = (clip: Clip): string => {
  const motion = clip.frames.map((frame) => {
    const root = [
      frame.root.x * CENTIMETERS,
      frame.root.y * CENTIMETERS,
      frame.root.z * CENTIMETERS,
    ];
    return numbers([...root, ...frame.rotations.flatMap(zxyOf)]);
  });
  return [
    "HIERARCHY",
    ...hierarchy(clip, 0, 0),
    "MOTION",
    `Frames: ${String(clip.frames.length)}`,
    `Frame Time: ${(1 / clip.fps).toFixed(6)}`,
    ...motion,
    "",
  ].join("\n");
};
