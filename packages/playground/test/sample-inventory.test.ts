import { expect, test } from "bun:test";
import {
  addBoardSample,
  emptyLayout,
  listBoardSamples,
  openBoardLayout,
  readBoardComponent,
  removeBoardSample,
  saveBoardLayout,
  writeSamplePosition,
} from "../src/world/board-layout";

test("headless sample moves and removals survive World round trip", () => {
  const layout = emptyLayout();
  const first = addBoardSample(layout, {
    id: "sample:first",
    component: "Text in a circle",
    position: { x: 4, y: 10 },
    text: "Harbor",
  });
  const second = addBoardSample(layout, {
    id: "sample:second",
    component: "Badge",
    position: { x: 16, y: 20 },
  });
  const position = { x: -50, y: 140 };
  writeSamplePosition(layout, first, position);
  expect(() => {
    writeSamplePosition(layout, first, { x: NaN, y: 140 });
  }).toThrow("finite coordinates");
  expect(removeBoardSample(layout, second)).toBe(true);
  expect(removeBoardSample(layout, second)).toBe(false);
  const reopened = openBoardLayout(saveBoardLayout(layout));
  expect(listBoardSamples(reopened)).toEqual([first]);
  expect(readBoardComponent(reopened, first)).toMatchObject({
    id: first,
    position,
    text: "Harbor",
  });
  expect(readBoardComponent(reopened, second)).toBeUndefined();
});
