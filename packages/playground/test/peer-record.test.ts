import { describe, expect, test } from "bun:test";
import type { CameraRig } from "@canvas-ir/motion";
import { PeerRecord } from "../src/motion/peer-record";

const rig = {
  pair: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: { x: 1, y: 0, z: 0 } },
  baseline: 2,
  inliers: 0.8,
  focal: { a: 1, b: 1 },
  stretch: 0.03,
} as unknown as CameraRig;

const pinhole = { focalX: 1, aspect: 1 };

describe("PeerRecord", () => {
  test("keeps the other camera's frames and what happened, on the take's clock", () => {
    const kept = new PeerRecord();
    kept.record(1000, rig);
    kept.keep({ at: 1100, pinhole, frame: { t: 0, hands: [] } });
    kept.arrived(1100);
    kept.arrived(1500);
    kept.now = 1600;
    kept.state({ fit: 0.91234, moments: 3, offset: 12.4, age: 40.2, ahead: 0, rig: true });
    kept.dropped("moved", 0.4);
    const other = kept.recorded("there");
    const live = other?.live ?? [];
    expect(other?.frames[0]?.t).toBe(100);
    expect(live.length).toBe(4);
    expect(live[0]?.kind).toBe("rig");
    expect(live[1]).toEqual({ t: 500, kind: "gap", ms: 400 });
    expect(live[2]).toMatchObject({ t: 600, fit: 0.912, offset: 12, age: 40 });
    expect(live[3]?.kind).toBe("dropped");
  });

  test("keeps nothing outside a recording", () => {
    const kept = new PeerRecord();
    kept.arrived(0);
    kept.arrived(1000);
    kept.keep({ at: 1000, pinhole, frame: { t: 0, hands: [] } });
    expect(kept.recorded("there")).toBeUndefined();
  });
});
