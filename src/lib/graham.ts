/**
 * Graham's revised valuation, matching the workbook's Template IV Calculator.
 *
 * Intrinsic value = EPS × (7 + 1 × g) × 4.4 / Y
 * where g is the growth rate in percent (10 means 10%, not 0.10)
 * and Y is the current AAA corporate bond yield in percent.
 *
 * The sheet fixes 7, the 1× weight on g, and the 4.4 baseline yield.
 * Acceptable buy price = intrinsic value × margin factor.
 * The sheet stores that factor as 85% when the owner wants a price 15%
 * below intrinsic value. Callers pass the haircut (0.15), and this
 * multiplies by (1 − haircut), which is the sheet's cell.
 *
 * "Difference" in the sheet is the formula price / intrinsic value,
 * not a dollar subtraction. Both figures are returned.
 */

export const NO_GROWTH_PE = 7;
export const GROWTH_WEIGHT = 1;
export const BASELINE_AAA = 4.4;
export const DEFAULT_MARGIN = 0.15;

export type GrahamSignal = "buy" | "sell";

export type GrahamResult = {
  intrinsic: number | null;
  acceptable: number | null;
  factor: number;
  dollarGap: number | null;
  priceToIntrinsic: number | null;
  signal: GrahamSignal | null;
  reason: string | null;
};

export function intrinsicValue(eps: number, growthPercent: number, yieldPercent: number): number | null {
  if (!Number.isFinite(eps) || !Number.isFinite(growthPercent) || !Number.isFinite(yieldPercent)) return null;
  if (eps <= 0 || yieldPercent <= 0) return null;
  const multiple = NO_GROWTH_PE + GROWTH_WEIGHT * growthPercent;
  if (multiple <= 0) return null;
  return (eps * multiple * BASELINE_AAA) / yieldPercent;
}

export function acceptableBuyPrice(intrinsic: number | null, margin: number): number | null {
  if (intrinsic == null || !Number.isFinite(intrinsic) || !Number.isFinite(margin)) return null;
  const factor = 1 - margin;
  if (factor <= 0) return null;
  return intrinsic * factor;
}

export function evaluateGraham(input: {
  eps: number | null;
  growthPercent: number | null;
  yieldPercent: number | null;
  margin: number;
  price: number | null;
}): GrahamResult {
  const factor = 1 - input.margin;
  const intrinsic =
    input.eps != null && input.growthPercent != null && input.yieldPercent != null
      ? intrinsicValue(input.eps, input.growthPercent, input.yieldPercent)
      : null;
  const acceptable = acceptableBuyPrice(intrinsic, input.margin);

  let reason: string | null = null;
  if (input.eps == null) reason = "Enter trailing EPS.";
  else if (input.eps <= 0) reason = "The formula is not used when EPS is zero or negative.";
  else if (input.growthPercent == null) reason = "Enter a growth rate.";
  else if (NO_GROWTH_PE + GROWTH_WEIGHT * input.growthPercent <= 0) {
    reason = "Growth is low enough that the earnings multiple in the formula is not positive.";
  } else if (input.yieldPercent == null || input.yieldPercent <= 0) {
    reason = "Enter the current AAA corporate yield.";
  }

  const price = input.price;
  const dollarGap = intrinsic != null && price != null ? price - intrinsic : null;
  const priceToIntrinsic = intrinsic != null && price != null && intrinsic !== 0 ? price / intrinsic : null;
  let signal: GrahamSignal | null = null;
  if (acceptable != null && price != null) signal = price <= acceptable ? "buy" : "sell";

  return { intrinsic, acceptable, factor, dollarGap, priceToIntrinsic, signal, reason };
}
