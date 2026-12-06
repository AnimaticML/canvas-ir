// What happened live with another camera in the room while a take was recorded: each calibration found, kept, turned
// down or dropped, and every few frames how well it fit and how old the other camera's views were. A take keeps it
// beside the other camera's frames, so a calibration that kept dropping or a view that lagged can be found afterwards.
import type { CameraPair } from "./triangulate";

/** A calibration as kept: a CameraRig (two-view-match.ts) without the person's limb lengths. */
export interface LiveRig {
  readonly pair: CameraPair;
  readonly baseline: number;
  readonly inliers: number;
  readonly focal: { readonly a: number; readonly b: number };
  readonly stretch: number;
  readonly swapped?: boolean;
}

/** Why a calibration was dropped: a camera moved, or this camera's person turned out to be someone else there. */
export type Dropped = "moved" | "someone else";

/**
 * How a calibration came to be used: in use when the take started, found, kept from a visit before, put by hand, or
 * sent by the other camera.
 */
export type RigSource = "start" | "found" | "restored" | "corrected" | "shared";

/** At a kept moment: how the calibration fits and how the other camera's view it was paired with lines up. */
export interface LiveState {
  readonly t: number;
  readonly kind: "state";
  /** The running share of points that fit the calibration in use; 1 with none. */
  readonly fit: number;
  /** How many moments the calibration in progress has. */
  readonly moments: number;
  /** The offset between the two cameras' frames, in ms. */
  readonly offset: number;
  /** How old the other camera's newest view was, on the room's clock, in ms. */
  readonly age: number;
  /** How far past the other camera's newest view this frame's moment was, in ms: its view there is carried on. */
  readonly ahead: number;
  /** Whether a calibration was in use. */
  readonly rig: boolean;
}

export type LiveEvent =
  | LiveState
  | { readonly t: number; readonly kind: "rig"; readonly how: RigSource; readonly rig: LiveRig }
  | { readonly t: number; readonly kind: "turned down"; readonly rig: LiveRig }
  | { readonly t: number; readonly kind: "dropped"; readonly why: Dropped; readonly fit: number }
  /** No view came from the other camera for `ms`, as they arrived on the room's clock. */
  | { readonly t: number; readonly kind: "gap"; readonly ms: number };
