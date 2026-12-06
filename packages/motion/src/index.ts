// Motion IR: what a camera sees of a person, turned into a body, its movements and, later, its actions, for any engine.
//
// The layers, each usable on its own:
// - landmarks.ts: what trackers report, by name (MediaPipe's body and hand points).
// - take.ts: takes, everything a tracker saw over a stretch of time, saved and loaded, to replay and compare.
// - setups.ts: camera setups, what each sees and what it leaves to be assumed.
// - skeleton.ts: the body's joints, bones, rest pose and proportions.
// - solve.ts: landmarks fitted to the skeleton at the person's own proportions, filtered, held through misses, placed
//   in front of the camera.
// - compare.ts: measures for judging a solve.
// - synthetic.ts: scripted takes with a known truth, for tests and demos; scripts.ts: the scripts they play.
// - fuse.ts, two-view.ts: several cameras on one person; two-view.ts calibrates a pair from the body and triangulates.
export * from "./vec";

export * from "./landmarks";

export * from "./take";

export * from "./take-live";

export * from "./take-save";

export * from "./people";

export * from "./people-take";

export * from "./two-view-people";

export * from "./live-people";

export * from "./agree";

export * from "./solve-people";

export * from "./setups";

export * from "./skeleton";

export * from "./filter";

export * from "./solve";

export * from "./compare";

export * from "./synthetic";

export * from "./scripts";

export * from "./retarget";

export * from "./correct";

export * from "./fuse";

export * from "./linalg";

export * from "./triangulate";

export * from "./epipolar";

export * from "./two-view";

export * from "./two-view-match";

export * from "./rig-reverse";

export * from "./rig-calibrator";

export * from "./view-track";

export * from "./two-view-take";

export { projection } from "./place-root";

export * from "./clip";

export * from "./bvh";

export * from "./gltf";

export * from "./calibration-guide";

export * from "./two-view-offset";

export * from "./two-view-sides";

export * from "./camera-place";

export * from "./two-view-coverage";

export * from "./level";

export * from "./face";

export * from "./face-solve";

export * from "./world-objects";

export * from "./hit-body";

export * from "./objects";
