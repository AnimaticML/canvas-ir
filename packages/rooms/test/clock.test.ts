import { expect, test } from "bun:test";
import { estimate } from "../src/clock";

test("clock: no samples, no estimate", () => {
  expect(estimate([])).toBeNull();
  expect(estimate([{ sent: 10, server: 0, received: 5 }])).toBeNull();
});

test("clock: the offset is the server's stamp less the round trip's midpoint", () => {
  expect(estimate([{ sent: 100, server: 1060, received: 120 }])).toEqual({
    offset: 950,
    roundTrip: 20,
  });
});

test("clock: slow round trips are left out, and the quickest quarter's median offset kept", () => {
  // The server is 500 ms ahead. Quick pings see it within a ms; slow ones were stamped late on the way back.
  const quick = [10, 11, 12, 13].map((trip, k) => ({
    sent: k * 1000,
    server: k * 1000 + 500 + trip / 2 + (k % 2 === 0 ? 1 : -1),
    received: k * 1000 + trip,
  }));
  const slow = [...Array(12).keys()].map((k) => ({
    sent: 9000 + k * 1000,
    server: 9000 + k * 1000 + 500 + 190,
    received: 9000 + k * 1000 + 200,
  }));
  const result = estimate([...slow, ...quick]);
  expect(result?.roundTrip).toBe(10);
  expect(Math.abs((result?.offset ?? 0) - 500)).toBeLessThanOrEqual(1);
});
