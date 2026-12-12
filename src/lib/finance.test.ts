import assert from "node:assert/strict";
import test from "node:test";
import { adjustEps, cagr, corridorMultiples, deriveTtmEps, fairValueMultiple, growthOf, splitFactorAfter } from "./finance";
import { overlayValueForYear, seriesFromMatrix } from "./overlay";

test("split adjustment uses only splits after the filing date", () => {
  const splits = [
    { date: "2021-07-20", ratio: 4 },
    { date: "2024-06-10", ratio: 10 },
  ];
  assert.equal(splitFactorAfter("2024-02-21", splits), 10);
  assert.equal(splitFactorAfter("2026-02-25", splits), 1);
  assert.equal(splitFactorAfter("2021-02-26", splits), 40);
  assert.ok(Math.abs(adjustEps(11.93, "2024-02-21", splits) - 1.193) < 1e-9);
});

test("fair value multiple floors at 15 and caps at 150", () => {
  assert.equal(fairValueMultiple(0.08).multiple, 15);
  assert.equal(fairValueMultiple(0.42).multiple, 42);
  assert.equal(fairValueMultiple(2.1).capped, true);
  assert.equal(fairValueMultiple(2.1).multiple, 150);
});

test("corridor runs from the high multiple down toward 15", () => {
  const steps = corridorMultiples(76, 40);
  assert.ok(steps[0] >= 76);
  assert.ok(steps[steps.length - 1] <= 40);
  assert.ok(steps.includes(40) || steps.some((step) => Math.abs(step - 40) < 3));
  assert.ok(steps.every((step, index) => index === 0 || step <= steps[index - 1]));
});

test("derived TTM EPS matches the last four NVDA quarters", () => {
  const ttm = deriveTtmEps(
    [
      { end: "2025-04-27", value: 0.76 },
      { end: "2025-07-27", value: 1.08 },
      { end: "2025-10-26", value: 1.3 },
      { end: "2026-04-26", value: 2.39 },
      { end: "2026-07-26", value: 2.46 },
      { end: "2026-10-25", value: 2.7 },
    ],
    [
      { end: "2025-01-26", value: 2.94 },
      { end: "2026-01-25", value: 4.9 },
    ],
  );
  assert.ok(ttm != null);
  assert.ok(Math.abs(ttm - 9.31) < 0.02);
});

test("growth of 10000 counts a dividend after purchase", () => {
  const result = growthOf(
    [
      { date: "2024-01-31", close: 100, adjClose: 100 },
      { date: "2025-01-31", close: 110, adjClose: 112 },
    ],
    [{ date: "2024-06-15", amount: 2 }],
  );
  assert.ok(result);
  assert.equal(result.dividendsCollected, 200);
  assert.ok(Math.abs(result.endingValue - 11200) < 1e-6);
  assert.ok(Math.abs((result.capitalReturn ?? 0) - 0.1) < 1e-9);
});

test("cagr is null when the base is not positive", () => {
  assert.equal(cagr(-1, 2, 3), null);
  assert.ok(Math.abs((cagr(1, 1.21, 2) ?? 0) - 0.1) < 1e-9);
});

test("wide and long spreadsheets become overlay series", () => {
  const wide = seriesFromMatrix([
    ["metric", "2022", "2023", "2024"],
    ["Desk EPS", 1.2, 1.5, 1.8],
  ]);
  assert.equal(wide.length, 1);
  assert.equal(wide[0].name, "Desk EPS");
  assert.equal(wide[0].points[2].value, 1.8);
  assert.equal(overlayValueForYear(wide[0], "2024-01-28"), 1.8);

  const long = seriesFromMatrix([
    ["date", "custom"],
    ["2023-01-31", 4],
    ["2024-01-31", 5],
  ]);
  assert.equal(long[0].points.length, 2);
  assert.equal(long[0].name, "custom");
});
