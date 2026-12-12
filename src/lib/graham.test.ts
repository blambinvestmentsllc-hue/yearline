import assert from "node:assert/strict";
import test from "node:test";
import { acceptableBuyPrice, evaluateGraham, intrinsicValue } from "./graham";

test("workbook QQQ example matches the sheet formula", () => {
  const value = intrinsicValue(31.9, 15, 4.8);
  assert.ok(value != null);
  assert.ok(Math.abs(value - 643.3166667) < 1e-6);
});

test("acceptable buy price is intrinsic value times 85 percent", () => {
  const value = intrinsicValue(31.9, 15, 4.8);
  const buy = acceptableBuyPrice(value, 0.15);
  assert.ok(value != null && buy != null);
  assert.ok(Math.abs(buy - value * 0.85) < 1e-9);
});

test("buy when price is at or under the acceptable price, otherwise sell", () => {
  const under = evaluateGraham({ eps: 31.9, growthPercent: 15, yieldPercent: 4.8, margin: 0.15, price: 500 });
  const over = evaluateGraham({ eps: 31.9, growthPercent: 15, yieldPercent: 4.8, margin: 0.15, price: 640.57 });
  assert.equal(under.signal, "buy");
  assert.equal(over.signal, "sell");
  assert.ok(over.priceToIntrinsic != null && Math.abs(over.priceToIntrinsic - 640.57 / 643.3166667) < 1e-6);
});

test("non-positive EPS does not produce an intrinsic value", () => {
  assert.equal(intrinsicValue(0, 10, 4.8), null);
  assert.equal(intrinsicValue(-1, 10, 4.8), null);
  const result = evaluateGraham({ eps: -2, growthPercent: 10, yieldPercent: 4.8, margin: 0.15, price: 20 });
  assert.equal(result.signal, null);
  assert.equal(result.intrinsic, null);
});
