import { expect, test } from "bun:test";
import { DEFAULT_VISITS } from "../src/chart-data";
import {
  addBoardSample,
  emptyLayout,
  openBoardLayout,
  readBoardComponent,
  saveBoardLayout,
  writeChartVisit,
  writeChartVisitEdits,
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

test("month edits preserve intervening changes and reject a stale value for the same month", () => {
  const layout = emptyLayout();
  const id = "sample:monthly";
  addBoardSample(layout, { id, component: "D3 chart", position: { x: 10, y: 20 } });
  writeChartVisit(layout, id, { month: 1, expected: 51, visits: 61 });
  writeChartVisit(layout, id, { month: 0, expected: 42, visits: 80 });
  expect(() => {
    writeChartVisit(layout, id, { month: 0, expected: 42, visits: 90 });
  }).toThrow("Visits for Jan changed");
  expect(openBoardLayout(saveBoardLayout(layout)).samples[id]?.visits).toEqual([
    80,
    61,
    ...DEFAULT_VISITS.slice(2),
  ]);
});

test("a batch updates only its months and rejects stale drafts without a partial save", () => {
  const layout = emptyLayout();
  const id = "sample:monthly";
  addBoardSample(layout, { id, component: "D3 chart", position: { x: 10, y: 20 } });
  writeChartVisit(layout, id, { month: 1, expected: 51, visits: 70 });
  writeChartVisitEdits(layout, id, [
    { month: 0, expected: 42, visits: 80 },
    { month: 2, expected: 48, visits: 92 },
  ]);
  expect(() => {
    writeChartVisitEdits(layout, id, [
      { month: 2, expected: 92, visits: 95 },
      { month: 0, expected: 42, visits: 90 },
    ]);
  }).toThrow("Visits for Jan changed");
  expect(openBoardLayout(saveBoardLayout(layout)).samples[id]?.visits?.slice(0, 3)).toEqual([
    80, 70, 92,
  ]);
});

test("an empty batch keeps default D3 visits implicit", () => {
  const layout = emptyLayout();
  const id = "sample:defaults";
  addBoardSample(layout, { id, component: "D3 chart", position: { x: 10, y: 20 } });
  const original = saveBoardLayout(layout);
  writeChartVisitEdits(layout, id, []);
  const saved = saveBoardLayout(layout);
  expect(saved).toBe(original);
  expect(openBoardLayout(saved).samples[id]?.visits).toBeUndefined();
});
