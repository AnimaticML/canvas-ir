// From what the tracker saw to a body: each frame's landmarks are filtered, fitted to the skeleton at this person's own
// proportions (learned as the take goes), with what isn't seen held a moment and then eased to what the setup says it
// most likely is doing, and placed in front of the camera where the image says it stands.
//
// The result keeps its bones the same length from frame to frame, says how sure it is of each joint, and gives each
// bone's rotation, which is what a character is driven from.
import type { Body } from "./body";
import { bodyOf, headLeftOf } from "./body-of";
import { REST_FRAMES, boneFrames } from "./bone-frames";
import {
  acrossLine,
  directions,
  forwardJoints,
  pair,
  pointOf,
  seenAll,
  sided,
} from "./bone-directions";
import type { Memory, Sight } from "./bone-directions";
import type { Correction } from "./correct";
import { PointsFilter } from "./filter";
import { H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { FaceFilter } from "./face-solve";
import { FootLock } from "./foot-lock";
import { settingsOf } from "./solve-options";
import type { SolveOptions } from "./solve-options";
import { Contacts, standOutOf } from "./contact";
import { Lean } from "./lean";
import { reachHands } from "./arm-reach";
import type { WorldObject } from "./world-objects";
import { reachFeet } from "./leg-reach";
import { liftBody, plantFeet } from "./lift";
import { limitDirections } from "./limits";
import { twoViewTake } from "./two-view-take";
import type { TwoViewOptions } from "./two-view-take";
import type { Placed, Refining } from "./lift";
import { placeRoot, projection } from "./place-root";
import { proportionsFor } from "./skeleton";
import type { Joints, Proportions } from "./skeleton";
import { SETUPS } from "./setups";
import type { Setup } from "./setups";
import { hangHands, matchHands, moveHands, toBody } from "./solve-hands";
import type { Hung, Matched } from "./solve-hands";
import type { CameraInfo, Frame, Take } from "./take";
import { IDENTITY, distance, median, rotate, v } from "./vec";
import type { Quat, Vec3 } from "./vec";
import { levelTurn, unlevel } from "./level";
import { nth } from "./nth";

export type { Body, HandState, JointSource, JointState } from "./body";

export { REST_FRAMES, boneFrames };

export type { FrameHints } from "./bone-frames";

export { placeRoot };

export type { RootSight } from "./place-root";

export type { SolveOptions } from "./solve-options";

/** The measurements calibration learns. */
type Measure = keyof Proportions;

/** Which landmarks each length is measured between: one at each end, or the middle of two. */
const MEASURES: readonly (readonly [Measure, readonly number[], readonly number[]])[] = [
  ["shoulderWidth", [P.leftShoulder], [P.rightShoulder]],
  ["hipWidth", [P.leftHip], [P.rightHip]],
  ["torso", pair("Hip"), pair("Shoulder")],
  ["neck", pair("Shoulder"), pair("Ear")],
  ...(["left", "right"] as const).flatMap((side) =>
    (
      [
        ["upperArm", "Shoulder", "Elbow"],
        ["forearm", "Elbow", "Wrist"],
        ["thigh", "Hip", "Knee"],
        ["shin", "Knee", "Ankle"],
        ["foot", "Ankle", "FootIndex"],
      ] as const
    ).map(([key, from, to]) => [key, [sided(side, from)], [sided(side, to)]] as const),
  ),
];

/** Fits each frame's landmarks to the skeleton, frame after frame, keeping what it learns about the person. */
export class Solver {
  readonly setup: Setup;

  private readonly settings: ReturnType<typeof settingsOf>;

  private readonly base: Proportions;

  private readonly measured = new Map<Measure, number[]>();

  private readonly poseFilter: PointsFilter | null;

  private readonly imageFilter: PointsFilter | null;

  private readonly correction: Correction | undefined;

  private readonly rootFilter: PointsFilter | null;

  /** The turn that levels this frame with the floor, from the camera's up (level.ts). */
  private turn: Quat = IDENTITY;

  private readonly feet = new FootLock();

  private readonly face = new FaceFilter();

  private readonly contacts = new Contacts();

  private readonly lean = new Lean();

  /** Things the person can touch; may be changed between frames, as objects are found. */
  world: readonly WorldObject[];

  private readonly handFilters: { left: PointsFilter | null; right: PointsFilter | null };

  /** Each bone's last direction and when it was last seen, and the last lines across the body. */
  private readonly memory: Memory;

  private cached: Proportions;

  constructor(options: SolveOptions) {
    this.setup = SETUPS[options.setup];
    this.settings = settingsOf(options, this.setup);
    this.base = proportionsFor(options.height);
    this.cached = this.base;
    const filter = () => this.settings.filter && new PointsFilter(this.settings.filter);
    this.poseFilter = filter();
    this.imageFilter = filter();
    this.correction = options.correction;
    this.world = options.world ?? [];
    this.rootFilter = filter();
    this.handFilters = { left: filter(), right: filter() };
    const { visible, hold } = this.settings;
    this.memory = { setup: this.setup, visible, hold, last: new Map(), across: {} };
  }

  /** The person's proportions as learned so far: measured where enough was seen, the rest scaled to match. */
  get proportions(): Proportions {
    return this.cached;
  }

  reset(): void {
    this.poseFilter?.reset();
    this.imageFilter?.reset();
    this.rootFilter?.reset();
    this.feet.reset();
    this.face.reset();
    this.contacts.reset();
    this.lean.reset();
    this.handFilters.left?.reset();
    this.handFilters.right?.reset();
    this.memory.last.clear();
  }

  /** The body in one frame. Frames are expected in order of time. */
  solve(frame: Frame, camera: CameraInfo): Body {
    this.turn = levelTurn(camera.up);
    const { sight, tracked } = this.sightOf(frame, camera);
    const matched = matchHands(frame);
    this.calibrate(sight, matched);
    const { memory, cached: proportions } = this;
    const dirs = directions(memory, sight, matched);
    const hipsLeft = acrossLine(memory, sight, {
      key: "hipsAcross",
      part: "Hip",
      fallback: v(1, 0, 0),
    });
    const shouldersLeft = acrossLine(memory, sight, {
      key: "shouldersAcross",
      part: "Shoulder",
      fallback: hipsLeft,
    });
    const refining: Refining = {
      dirs,
      memory,
      t: frame.t,
      proportions,
      across: { hipsLeft, shouldersLeft },
    };
    const root = this.rootOf(frame, camera, { world: sight.world, tracked });
    const refined = this.refine(refining, { frame, camera, root, sight });
    const planted = this.planted(refining, refined, sight.world ? root : null);
    const filters = this.handFilters;
    const hung = hangHands({ t: frame.t, proportions, filters }, matched, planted.joints);
    const { hands, stood } = this.touching(refining, hung, planted.stood);
    const headLeft = headLeftOf(sight, memory, refining.across);
    const body = bodyOf(
      { joints: hands.joints, dirs, headLeft, palmAcross: hands.palmAcross },
      { t: frame.t, root: stood, hands: hands.states, proportions, seen: !!sight.world },
    );
    const view = { aspect: camera.width / camera.height, turn: this.turn };
    const face = this.face.next(frame.face, frame.t, view);
    return face ? { ...body, face } : body;
  }

  /** Where the body stands, and its joints, with its planted feet kept where they were put down (foot-lock.ts). */
  private planted(refining: Refining, joints: Joints, root: Vec3 | null) {
    if (!this.settings.lockFeet || !root) {
      return { joints, stood: root };
    }
    const ankles = { left: joints.leftAnkle, right: joints.rightAnkle };
    const held = this.feet.next(refining.t, root, ankles);
    const reached = reachFeet(refining, joints, held.reach);
    if (!this.settings.balance) {
      return { joints: reached, stood: held.root };
    }
    const at = { t: refining.t, root: held.root };
    return { joints: this.lean.next(at, refining, reached), stood: held.root };
  }

  /** The body out of the world's objects, its hands held on them where they rest (contact.ts). */
  private touching(refining: Refining, hands: Hung, root: Vec3 | null) {
    if (!this.world.length || !root) {
      return { hands, stood: root };
    }
    const { joints } = hands;
    const stood = standOutOf({ root, joints, proportions: refining.proportions }, this.world);
    const body = { root: stood, joints, proportions: refining.proportions };
    const touch = this.contacts.next(refining.t, body, this.world);
    return { hands: moveHands(hands, reachHands(refining, joints, touch.reach)), stood };
  }

  /** What the frame shows: its points corrected, filtered and in body space, and how visible each was. */
  private sightOf(frame: Frame, camera: CameraInfo) {
    const { pose } = frame;
    const tracked =
      pose && this.correction
        ? this.correction.apply(pose, camera, this.settings.visible)
        : pose?.world;
    const body = tracked?.map(toBody);
    const world = body && this.poseFilter ? this.poseFilter.next(body, frame.t) : (body ?? null);
    const seenAt = (i: number): number => pose?.world[i]?.visibility ?? (pose ? 1 : 0);
    const sight: Sight = { t: frame.t, world, seenAt };
    return { sight, tracked };
  }

  /** Lengths measured between landmarks seen clearly, and each hand's size from its own metric points. */
  private calibrate(sight: Sight, matched: Matched): void {
    if (sight.world) {
      this.calibrateLengths(sight);
    }
    for (const hand of Object.values(matched)) {
      if (hand.score > 0.6) {
        this.measure(
          "hand",
          distance(toBody(nth(hand.world, H.wrist)), toBody(nth(hand.world, H.middleMcp))),
        );
      }
    }
    this.updateProportions();
  }

  private calibrateLengths(sight: Sight): void {
    const sure = Math.max(this.settings.visible, 0.8);
    for (const [key, from, to] of MEASURES) {
      if (seenAll(sight, [...from, ...to]) >= sure) {
        this.measure(key, distance(pointOf(sight, from), pointOf(sight, to)));
      }
    }
  }

  private measure(key: Measure, value: number): void {
    if (!this.settings.calibrating || !(value > 0.01)) {
      return;
    }
    let list = this.measured.get(key);
    if (!list) {
      this.measured.set(key, (list = []));
    }
    list.push(value);
    if (list.length > 600) {
      list.shift();
    }
  }

  private updateProportions(): void {
    const known: Partial<Record<Measure, number>> = {};
    const ratios: number[] = [];
    for (const [key, list] of this.measured) {
      if (list.length < 10) {
        continue;
      }
      known[key] = median(list);
      ratios.push(known[key] / this.base[key]);
    }
    const k = ratios.length ? median(ratios) : 1;
    const out = {} as Record<Measure, number>;
    for (const key of Object.keys(this.base) as Measure[]) {
      out[key] = known[key] ?? this.base[key] * k;
    }
    this.cached = out;
  }

  /** Where the body stands from the camera: the move that lays its points over where the image saw them. */
  private rootOf(
    frame: Frame,
    camera: CameraInfo,
    seen: { world: Sight["world"]; tracked: readonly Landmark[] | undefined },
  ): Vec3 | null {
    if (!seen.world || !frame.pose) {
      return null;
    }
    // Placed from the image, in the camera's own axes; then turned level with the body.
    const sight = {
      image: frame.pose.image,
      body: seen.world.map((point) => unlevel(point, this.turn)),
      visible: this.settings.visible,
      raw: seen.tracked,
    };
    const placed = placeRoot(sight, camera, this.setup);
    const root = placed && rotate(this.turn, placed);
    return root && this.rootFilter ? nth(this.rootFilter.next([root], frame.t), 0) : root;
  }

  /** The joints, from the bones' directions refined by the image's depth and by the floor, where those apply. */
  private refine(
    refining: Refining,
    at: { frame: Frame; camera: CameraInfo; root: Vec3 | null; sight: Sight },
  ): Joints {
    const { frame, root } = at;
    const lifted =
      this.settings.lift && root && frame.pose
        ? liftBody(refining, this.placed(frame, at.camera, root))
        : forwardJoints(refining.dirs, refining.proportions, refining.across);
    const planted = this.settings.floor ? plantFeet(refining, at.sight, lifted) : lifted;
    if (!this.settings.limits) {
      return planted;
    }
    limitDirections(refining.dirs, refining.across);
    return forwardJoints(refining.dirs, refining.proportions, refining.across);
  }

  /** Where the body was placed, the image's points filtered, and the camera's rays through them. */
  private placed(frame: Frame, camera: CameraInfo, root: Vec3): Placed {
    const { focalX, aspect } = projection(camera, this.setup);
    const raw = (frame.pose?.image ?? []).map((landmark) => v(landmark.x, landmark.y, 0));
    const image = this.imageFilter ? this.imageFilter.next(raw, frame.t) : raw;
    const turn = this.turn;
    const ray = (vec: Vec3): Vec3 =>
      rotate(turn, v((vec.x - 0.5) / focalX, (-(vec.y - 0.5) * aspect) / focalX, -1));
    return { root, ray, image };
  }
}

/** Every frame of a take through a fresh solver; a take with a second camera's views gets its depth from both. */
export const solveTake = (
  take: Take,
  options: Partial<SolveOptions> & { twoView?: boolean; rigs?: TwoViewOptions["rigs"] } = {},
): Body[] => {
  const solver = new Solver({ setup: take.setup, ...options });
  const both =
    options.twoView === false
      ? null
      : twoViewTake(take, { height: options.height, rigs: options.rigs });
  const frames = both?.frames ?? take.frames;
  const camera = both?.camera ?? take.camera;
  return frames.map((frame) => solver.solve(frame, camera));
};
