import { describe, expect, test } from "bun:test";
import { outlineOf, snapControls, snapSettings } from "../src/index";

describe("inspector", () => {
  test("snapping controls map their groups to the board's snap kinds", () => {
    const controls = snapControls();
    expect(snapSettings(controls).kinds).toContain("vertex");
    controls.kinds.delete("points");
    controls.radius = 12;
    const snapSettingsS = snapSettings(controls);
    expect(snapSettingsS.kinds).toEqual(["bounds", "path"]);
    expect(snapSettingsS.radius).toBe(12);
  });

  test("the accessibility tree reads as indented lines", () => {
    const tree = [
      {
        id: "a",
        role: "group",
        label: "Card",
        bounds: null,
        children: [
          { id: "b", role: "button", label: "Press", value: 2, bounds: null, children: [] },
        ],
      },
    ];
    expect(outlineOf(tree as never)).toEqual(['group "Card"', '  button "Press" = 2']);
  });
});
