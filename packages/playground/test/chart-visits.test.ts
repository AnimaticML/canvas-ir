import { expect, test } from "bun:test";
import { DEFAULT_VISITS } from "../src/chart-data";
import {
  addBoardSample,
  emptyLayout,
  openBoardLayout,
  readBoardComponent,
  saveBoardLayout,
  writeChartVisits,
} from "../src/world/board-layout";

test("D3 chart visits validate and reopen independently", () => {
  const layout = emptyLayout();
  const id = "sample:west";
  const visits = [...DEFAULT_VISITS];
  addBoardSample(layout, { id, component: "D3 chart", position: { x: 10, y: 20 }, visits });
  addBoardSample(layout, { id: "sample:east", component: "D3 chart", position: { x: 50, y: 20 } });
  visits[0] = 70;
  expect(readBoardComponent(layout, id)?.visits).toEqual(DEFAULT_VISITS);
  writeChartVisits(layout, id, visits);
  const reopened = openBoardLayout(saveBoardLayout(layout));
  expect(reopened.samples[id]?.visits).toEqual(visits);
  expect(reopened.samples["sample:east"]?.visits).toBeUndefined();
  for (const invalid of [[1], [111, ...visits.slice(1)], [0.1, ...visits.slice(1)]]) {
    expect(() => {
      writeChartVisits(reopened, id, invalid);
    }).toThrow("visit");
  }
  expect(reopened.samples[id]?.visits).toEqual(visits);
});
