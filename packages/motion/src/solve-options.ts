// What a solver can be told (solve.ts), and its settings with their defaults filled in.
import type { Correction } from "./correct";
import { FILTER_DEFAULTS } from "./filter";
import type { FilterOptions } from "./filter";
import type { Setup, SetupId } from "./setups";
import type { WorldObject } from "./world-objects";

export interface SolveOptions {
  readonly setup: SetupId;
  /** The person's height in meters, when known: sets the scale before the take has shown enough to measure. */
  readonly height?: number;
  /** Smoothing; false to take the landmarks as they come. */
  readonly filter?: FilterOptions | false;
  /** How visible a landmark must be to count as seen, 0 to 1. */
  readonly visible?: number;
  /** Whether to keep learning the person's proportions from what is seen. Default true. */
  readonly calibrate?: boolean;
  /** How long a part that went out of sight is held where it was before easing to its likely pose, in milliseconds. */
  readonly hold?: number;
  /**
   * Whether limbs and the torso take their depth from the image: each bone is laid along the ray through where the
   * image saw its far end, at its known length from its near end, with the tracker's own depth only choosing between
   * the two places that fit. The tracker's 3D points are good across the image and poor in depth. Default true.
   */
  readonly lift?: boolean;
  /**
   * Whether a standing person's feet are laid on the floor, where the setup has one: a foot whose ankle is as low as
   * the lower of the two is taken as planted, flat as in the rest pose, turned the way the tracker saw it point.
   * The tracker's feet point steeply down at the camera, and a planted foot can't. Default true.
   */
  readonly floor?: boolean;
  /** Whether a planted foot is kept where it was put down, with the feet on the floor (foot-lock.ts). Default true. */
  readonly lockFeet?: boolean;
  /** A learned correction of the tracker's 3D points, applied before anything else (see correct.ts). */
  readonly correction?: Correction;
  /**
   * Whether each joint is kept within what a body can do (limits.ts): knees bend only backward, elbows and knees
   * don't fold through themselves, arms reach only so far behind the back, and so on. Default true.
   */
  readonly limits?: boolean;
  /**
   * Things the person can touch, where they stand (world-objects.ts): a hand coming to rest on one is held on it, and
   * nothing is seen through one (contact.ts). Default none.
   */
  readonly world?: readonly WorldObject[];
  /**
   * Whether a body standing still on the floor is kept balanced: where its centre of mass is more than a few
   * centimeters from over its feet, the upper body is turned about the hips, up to 15°, to bring it back (lean.ts).
   * Applies with the feet locked. Default false, until real takes say whether it helps.
   */
  readonly balance?: boolean;
}


/** Feet are laid on the floor only for a standing person in a setup that has one. */
const floorOf = (options: SolveOptions, setup: Setup): boolean =>
  (options.floor ?? true) && setup.ground === "floor" && setup.stance === "standing";

const filterOf = (options: SolveOptions): FilterOptions | null =>
  options.filter === false ? null : (options.filter ?? FILTER_DEFAULTS);

/** What the solver holds the body to: what joints can do, and balance. */
const bodySettingsOf = (options: SolveOptions) => ({
  limits: options.limits ?? true,
  balance: options.balance ?? false,
});

/** The solver's settings, with their defaults filled in. */
export const settingsOf = (options: SolveOptions, setup: Setup) => ({
  visible: options.visible ?? 0.5,
  hold: options.hold ?? 400,
  calibrating: options.calibrate ?? true,
  lift: options.lift ?? true,
  floor: floorOf(options, setup),
  lockFeet: floorOf(options, setup) && (options.lockFeet ?? true),
  filter: filterOf(options),
  ...bodySettingsOf(options),
});

