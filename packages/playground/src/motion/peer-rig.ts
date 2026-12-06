// Which calibration with another camera is in use, and where it came from: found here, kept from an earlier visit,
// corrected by hand, or sent by the other camera. A calibration found later replaces the one in use only when it fits
// at least as well, or when the one in use is being replaced; one corrected by hand or sent from there is kept.
import { reversedRig } from "@canvas-ir/motion";
import type { CameraRig, RigSource } from "@canvas-ir/motion";
import type { PeerRecord } from "./peer-record";

/** The calibration found here is sent to the other camera this often, in ms, besides whenever it changes. */
const SHARE_EVERY = 5000;

export class RigInUse {
  private current: CameraRig | null = null;

  /** Whether it is one kept from an earlier visit, not yet calibrated again. */
  restored = false;

  /** Whether it was corrected by hand, so a calibration found later doesn't replace it. */
  corrected = false;

  /** Whether it came from the other camera, which calibrates for both. */
  shared = false;

  /** Whether a new calibration is being found to replace it. */
  replacing = false;

  /** How many times a calibration found later replaced the one in use. */
  replaced = 0;

  private lastShared = -Infinity;

  /** Called with each calibration taken here, to keep it; with null when it is dropped. */
  onRig: ((rig: CameraRig | null) => void) | undefined;

  /** Called with the calibration found here now and then, to send to the other camera, which may use it reversed. */
  onShare: ((rig: CameraRig) => void) | undefined;

  constructor(private readonly kept: PeerRecord) {}

  get rig(): CameraRig | null {
    return this.current;
  }

  private use(rig: CameraRig, how: RigSource): void {
    this.kept.rig(how, rig);
    this.current = rig;
    this.restored = false;
    this.corrected = false;
    this.shared = false;
    this.replacing = false;
    this.lastShared = -Infinity;
  }

  /** Offers a calibration found here, `anew` when the fields of view were looked for again; true when it is taken. */
  offer(rig: CameraRig, anew: boolean): boolean {
    if (!this.wanted(rig, anew)) {
      this.kept.turnedDown(rig);
      return false;
    }
    this.replaced += this.current ? 1 : 0;
    this.onRig?.(rig);
    this.use(rig, "found");
    return true;
  }

  private wanted(rig: CameraRig, anew: boolean): boolean {
    if (this.corrected || this.shared) {
      return false;
    }
    const current = this.current;
    return anew || this.restored || this.replacing || !current || rig.inliers >= current.inliers;
  }

  restore(rig: CameraRig): void {
    this.use(rig, "restored");
    this.restored = true;
  }

  correct(rig: CameraRig): void {
    this.onRig?.(rig);
    this.use(rig, "corrected");
    this.corrected = true;
  }

  /** Uses the other camera's calibration, sent from there, reversed; logged the first time only. */
  adopt(theirs: CameraRig): void {
    const rig = reversedRig(theirs);
    if (this.shared) {
      this.current = rig;
      return;
    }
    this.use(rig, "shared");
    this.shared = true;
  }

  /** Sends the calibration found here to the other camera, now and then. */
  share(at: number): void {
    if (this.current && !this.shared && at - this.lastShared >= SHARE_EVERY) {
      this.lastShared = at;
      this.onShare?.(this.current);
    }
  }

  /** Keeps the calibration in use, if any, until a new one is found. */
  replace(): void {
    this.replacing = this.current !== null;
  }

  /** Drops the calibration in use. */
  forget(): void {
    if (this.current) {
      this.onRig?.(null);
    }
    this.current = null;
    this.restored = false;
    this.corrected = false;
    this.shared = false;
    this.replacing = false;
  }
}
