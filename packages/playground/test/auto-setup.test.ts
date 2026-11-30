import { expect, test } from "bun:test";
import { SCRIPTS, synthesize } from "@canvas-ir/motion";
import type { Frame } from "@canvas-ir/motion";
import { AutoSetup } from "../src/motion/auto-setup";

const framesOf = (setup: "desk" | "phone-stand"): readonly Frame[] => {
  const script = SCRIPTS.find((each) => each.setup === setup);
  if (!script) {
    throw new Error(`no ${setup} script`);
  }
  return synthesize(script).take.frames;
};

test("auto setup: a front camera that sees the legs is a phone on a stand, and one that doesn't is a desk webcam", () => {
  const auto = new AutoSetup("user");
  expect(auto.setup).toBe("desk");
  for (const frame of framesOf("phone-stand")) {
    auto.see(frame);
  }
  expect(auto.setup).toBe("phone-stand");
  for (const frame of framesOf("desk")) {
    auto.see(frame);
  }
  expect(auto.setup).toBe("desk");
});

test("auto setup: a rear camera looks at someone else", () => {
  const auto = new AutoSetup("environment");
  for (const frame of framesOf("phone-stand")) {
    expect(auto.see(frame)).toBe(false);
  }
  expect(auto.setup).toBe("rear-person");
});
