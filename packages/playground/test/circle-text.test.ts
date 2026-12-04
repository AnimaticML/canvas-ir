import { expect, test } from "bun:test";
import {
  addBoardSample,
  emptyLayout,
  openBoardLayout,
  saveBoardLayout,
  writeSampleText,
} from "../src/world/board-layout";

test("headless sample text edits retain identity, position and sibling text", () => {
  const layout = emptyLayout();
  const harbor = {
    id: "sample:harbor",
    component: "Text in a circle",
    position: { x: 4, y: 10 },
    text: "Harbor",
  };
  const market = { ...harbor, id: "sample:market", text: "Market" };
  addBoardSample(layout, harbor);
  addBoardSample(layout, market);
  writeSampleText(layout, harbor.id, "Marina");
  expect(openBoardLayout(saveBoardLayout(layout)).samples).toEqual({
    [harbor.id]: { ...harbor, text: "Marina" },
    [market.id]: market,
  });
  expect(() => {
    writeSampleText(layout, harbor.id, " ");
  }).toThrow("Sample text");
  expect(layout.samples[harbor.id]?.text).toBe("Marina");
  writeSampleText(layout, harbor.id);
  expect(layout.samples[harbor.id]?.text).toBeUndefined();
});
