export function yearFrac(startIso: string, endIso: string): number {
  const ms = Date.parse(`${endIso}T00:00:00Z`) - Date.parse(`${startIso}T00:00:00Z`);
  return ms / (365.25 * 86400000);
}

export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const whole = Math.trunc(years);
  const dt = new Date(Date.UTC(y + whole, (m ?? 1) - 1, d || 1));
  return dt.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const dt = new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000);
  return dt.toISOString().slice(0, 10);
}

export function fyLabel(iso: string): string {
  const [y, m] = iso.split("-");
  return `${m}/${y.slice(2)}`;
}

export function cagr(start: number, end: number, years: number): number | null {
  if (!(start > 0) || !(end > 0) || !(years > 0)) return null;
  return (end / start) ** (1 / years) - 1;
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

export function yoyChange(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || !(previous > 0)) return null;
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  return current / previous - 1;
}

export type SplitEvent = { date: string; ratio: number };

/** Product of split ratios whose dates are after the filing that reported the number. */
export function splitFactorAfter(filed: string, splits: SplitEvent[]): number {
  let factor = 1;
  for (const split of splits) {
    if (split.date > filed && split.ratio > 0) factor *= split.ratio;
  }
  return factor;
}

export function adjustEps(reported: number, filed: string, splits: SplitEvent[]): number {
  return reported / splitFactorAfter(filed, splits);
}

export function adjustShares(reported: number, filed: string, splits: SplitEvent[]): number {
  return reported * splitFactorAfter(filed, splits);
}

/**
 * Fair value multiple follows the usual price-to-earnings chart rule:
 * the period growth rate (in percent) when that rate is above 15, otherwise 15.
 * Extreme rates are capped so one near-zero base year cannot explode the scale.
 */
export function fairValueMultiple(growth: number | null): { multiple: number; capped: boolean; raw: number | null } {
  if (growth == null || growth * 100 <= 15) return { multiple: 15, capped: false, raw: growth };
  const raw = growth * 100;
  if (raw > 150) return { multiple: 150, capped: true, raw: growth };
  return { multiple: raw, capped: false, raw: growth };
}

export function normalMultiple(priceToEarnings: number[]): number | null {
  const tight = priceToEarnings.filter((pe) => pe >= 2 && pe <= 150);
  if (tight.length >= 2) return mean(tight);
  const wide = priceToEarnings.filter((pe) => pe > 0 && pe <= 400);
  if (wide.length >= 1) return mean(wide);
  return null;
}

/** Five descending multiples from the high reference down to 15, with the normal multiple inserted when it is distinct. */
export function corridorMultiples(fair: number, normal: number | null): number[] {
  const top = Math.max(fair, normal ?? 0, 15);
  const bottom = 15;
  const count = 5;
  const steps: number[] = [];
  if (top / bottom < 1.08) {
    steps.push(round1(top));
  } else {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      steps.push(round1(top * (bottom / top) ** t));
    }
  }
  if (normal != null && normal > 0) {
    const rounded = round1(normal);
    const exists = steps.some((step) => Math.abs(step - rounded) / rounded < 0.06);
    if (!exists) steps.push(rounded);
  }
  const unique = [...new Set(steps.filter((n) => n > 0))].sort((a, b) => b - a);
  return unique.slice(0, 6);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function priceAsOf(months: { date: string; close: number }[], fyEnd: string): number | null {
  const limit = addDays(fyEnd, 20);
  let best: number | null = null;
  for (const month of months) {
    if (month.date <= limit) best = month.close;
    else break;
  }
  return best;
}

export type Blended = {
  kind: "blended" | "ttm";
  eps: number;
  pe: number;
  epsYield: number;
};

export function blendedValuation(
  years: { fyEnd: string; estimate: boolean; gaapEps: number | null }[],
  price: number | null,
  today: string,
  ttmEps: number | null,
): Blended | null {
  if (price == null || !(price > 0)) return null;
  const estimates = years.filter((year) => year.estimate && year.gaapEps != null && year.gaapEps > 0);
  const actuals = years.filter((year) => !year.estimate && year.gaapEps != null);
  if (estimates.length === 0) {
    if (ttmEps != null && ttmEps > 0) {
      return { kind: "ttm", eps: ttmEps, pe: price / ttmEps, epsYield: ttmEps / price };
    }
    return null;
  }
  const current = estimates[0];
  const next = estimates[1] ?? current;
  const prevEnd = actuals.length > 0 ? actuals[actuals.length - 1].fyEnd : addYears(current.fyEnd, -1);
  const span = Date.parse(`${current.fyEnd}T00:00:00Z`) - Date.parse(`${prevEnd}T00:00:00Z`);
  const elapsed = span > 0 ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${prevEnd}T00:00:00Z`)) / span : 0;
  const weight = Math.min(1, Math.max(0, elapsed));
  const nextEps = next.gaapEps ?? current.gaapEps ?? 0;
  const eps = (1 - weight) * (current.gaapEps ?? 0) + weight * nextEps;
  if (!(eps > 0)) return null;
  return { kind: "blended", eps, pe: price / eps, epsYield: eps / price };
}

/**
 * Trailing twelve-month EPS from quarterly facts plus a derived fourth quarter.
 * Q4 is annual EPS minus the three quarters inside that fiscal year, which is
 * how the filings present a year when the 10-K has no standalone Q4 EPS fact.
 */
export function deriveTtmEps(
  quarters: { end: string; value: number }[],
  annuals: { end: string; value: number }[],
): number | null {
  const quarterList = [...quarters].sort((a, b) => a.end.localeCompare(b.end));
  const annualList = [...annuals].sort((a, b) => a.end.localeCompare(b.end));
  const points = new Map<string, number>();
  for (const quarter of quarterList) points.set(quarter.end, quarter.value);
  for (let i = 0; i < annualList.length; i++) {
    const prev = i === 0 ? "0000-01-01" : annualList[i - 1].end;
    const inside = quarterList.filter((quarter) => quarter.end > prev && quarter.end < annualList[i].end);
    if (inside.length < 3) continue;
    const q4 = annualList[i].value - inside.reduce((sum, quarter) => sum + quarter.value, 0);
    if (!Number.isFinite(q4) || points.has(annualList[i].end)) continue;
    points.set(annualList[i].end, q4);
  }
  const ordered = [...points.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (ordered.length < 4) return null;
  const last4 = ordered.slice(-4);
  const span = yearFrac(last4[0][0], last4[3][0]);
  if (span < 0.6 || span > 1.15) return null;
  return last4.reduce((sum, item) => sum + item[1], 0);
}

export type GrowthPath = {
  startDate: string;
  endDate: string;
  years: number;
  startPrice: number;
  endPrice: number;
  capitalReturn: number;
  dividendsCollected: number;
  endingValue: number;
  totalReturn: number;
  annualized: number | null;
  reinvestedReturn: number | null;
  reinvestedAnnualized: number | null;
  path: { date: string; value: number }[];
  pricePath: { date: string; value: number }[];
};

export function growthOf(
  months: { date: string; close: number; adjClose?: number | null }[],
  dividends: { date: string; amount: number }[],
  initial = 10000,
): GrowthPath | null {
  const bars = months.filter((month) => month.close > 0);
  if (bars.length < 2) return null;
  const start = bars[0];
  const end = bars[bars.length - 1];
  const shares = initial / start.close;
  const divs = [...dividends].filter((div) => div.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
  let cash = 0;
  let divIdx = 0;
  const path: { date: string; value: number }[] = [];
  const pricePath: { date: string; value: number }[] = [];
  for (const bar of bars) {
    while (divIdx < divs.length && divs[divIdx].date <= bar.date) {
      if (divs[divIdx].date > start.date) cash += shares * divs[divIdx].amount;
      divIdx++;
    }
    path.push({ date: bar.date, value: shares * bar.close + cash });
    pricePath.push({ date: bar.date, value: shares * bar.close });
  }
  const years = yearFrac(start.date, end.date);
  const endingValue = shares * end.close + cash;
  const totalReturn = endingValue / initial - 1;
  const capitalReturn = end.close / start.close - 1;
  const annualized = years >= 0.5 ? cagr(initial, endingValue, years) : null;
  const adjStart = start.adjClose && start.adjClose > 0 ? start.adjClose : null;
  const adjEnd = end.adjClose && end.adjClose > 0 ? end.adjClose : null;
  const reinvestedReturn = adjStart != null && adjEnd != null ? adjEnd / adjStart - 1 : null;
  const reinvestedAnnualized =
    adjStart != null && adjEnd != null && years >= 0.5 ? cagr(adjStart, adjEnd, years) : null;
  return {
    startDate: start.date,
    endDate: end.date,
    years,
    startPrice: start.close,
    endPrice: end.close,
    capitalReturn,
    dividendsCollected: cash,
    endingValue,
    totalReturn,
    annualized,
    reinvestedReturn,
    reinvestedAnnualized,
    path,
    pricePath,
  };
}

export function consecutiveDividendStats(annualDividends: { value: number | null }[]): {
  increases: number;
  payments: number;
} {
  const values = annualDividends.map((row) => row.value);
  let payments = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value != null && value > 0) payments += 1;
    else break;
  }
  let increases = 0;
  for (let i = values.length - 1; i > 0; i--) {
    const current = values[i];
    const previous = values[i - 1];
    if (current == null || previous == null || !(previous > 0) || !(current > previous)) break;
    increases += 1;
  }
  return { increases, payments };
}

export function windowCutoff(anchor: string, range: string): string | null {
  if (range === "MAX") return null;
  const years = Number.parseInt(range, 10);
  if (!Number.isFinite(years) || years <= 0) return null;
  return addYears(anchor, -years);
}

export function unixToNYDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

export function parseLooseDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const yearOnly = text.match(/^(?:fy\s*)?((?:19|20)\d{2})$/i);
  if (yearOnly) return `${yearOnly[1]}-12-31`;
  const monthYear = text.match(/^([A-Za-z]{3,9})\s+((?:19|20)\d{2})$/);
  if (monthYear) {
    const month = monthIndex(monthYear[1]);
    if (month) return lastDay(`${monthYear[2]}-${month}-01`);
  }
  const fyLabelMatch = text.match(/^(\d{1,2})\/(\d{2})$/);
  if (fyLabelMatch) {
    const month = fyLabelMatch[1].padStart(2, "0");
    const yy = Number(fyLabelMatch[2]);
    const year = yy <= 50 ? 2000 + yy : 1900 + yy;
    return lastDay(`${year}-${month}-01`);
  }
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (us) {
    const month = us[1].padStart(2, "0");
    const day = us[2].padStart(2, "0");
    const year = us[3].length === 2 ? (Number(us[3]) <= 50 ? 2000 + Number(us[3]) : 1900 + Number(us[3])) : Number(us[3]);
    return `${year}-${month}-${day}`;
  }
  return null;
}

function monthIndex(name: string): string | null {
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const idx = months.indexOf(name.slice(0, 3).toLowerCase());
  return idx >= 0 ? String(idx + 1).padStart(2, "0") : null;
}

function lastDayNum(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return String(day).padStart(2, "0");
}

function lastDay(isoDay: string): string {
  const [y, m] = isoDay.split("-");
  return `${y}-${m}-${lastDayNum(`${y}-${m}`)}`;
}

export function fiscalEndLabel(text: string): string | null {
  const parsed = parseLooseDate(text.trim());
  if (parsed) return parsed;
  const named = text.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!named) return null;
  const month = monthIndex(named[1]);
  if (!month) return null;
  return lastDay(`${named[2]}-${month}-01`);
}
