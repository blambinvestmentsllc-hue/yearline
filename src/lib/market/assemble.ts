import { cacheGet, cacheSet } from "../cache";
import { RateLimitError, takeToken } from "../rate-limit";
import {
  addDays,
  addYears,
  adjustEps,
  adjustShares,
  cagr,
  consecutiveDividendStats,
  deriveTtmEps,
  fyLabel,
  yearFrac,
  type SplitEvent,
} from "../finance";
import type { CompanyReport, GrowthEstimate, MetricId, YearRow } from "../types";
import { getFmpEstimates } from "./fmp";
import { getAaaYields } from "./fred";
import { getNasdaqEstimates, getNasdaqMonths, getNasdaqSnapshot } from "./nasdaq";
import { getSecData, type FiledNumber } from "./sec";
import { getYahooFundamentals, getYahooQuote, type YahooEstimate } from "./yahoo";

const inflight = new Map<string, Promise<CompanyReport | null>>();

export async function getCompany(symbol: string, viewer?: string): Promise<CompanyReport | null> {
  const clean = symbol.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(clean)) return null;
  if (viewer) {
    const viewerLimit = takeToken(`viewer:${viewer}`, 40, 10 * 60 * 1000);
    if (!viewerLimit.ok) throw new RateLimitError(viewerLimit.retryAfter);
  }
  const key = `company:${clean}`;
  const hit = cacheGet<CompanyReport | null>(key);
  if (hit !== undefined) return hit;
  const pending = inflight.get(clean);
  if (pending) return pending;
  const upstream = takeToken("upstream", 20, 60 * 1000);
  if (!upstream.ok) throw new RateLimitError(upstream.retryAfter);
  const promise = assemble(clean)
    .then((report) => cacheSet(key, report, report ? 10 * 60 * 1000 : 60 * 1000))
    .finally(() => inflight.delete(clean));
  inflight.set(clean, promise);
  return promise;
}

async function assemble(symbol: string): Promise<CompanyReport | null> {
  const warnings: string[] = [];
  const [yahoo, fundamentals, nasdaq, nasdaqEstimates, fmpEstimates, sec, yields, spy] = await Promise.all([
    getYahooQuote(symbol),
    getYahooFundamentals(symbol),
    getNasdaqSnapshot(symbol),
    getNasdaqEstimates(symbol),
    getFmpEstimates(symbol),
    getSecData(symbol),
    getAaaYields(),
    symbol === "SPY" ? Promise.resolve(null) : getYahooQuote("SPY"),
  ]);

  let months = yahoo?.months ?? [];
  let priceSource = "Yahoo Finance monthly prices, split-adjusted";
  if (months.length === 0) {
    months = await getNasdaqMonths(symbol);
    if (months.length > 0) {
      priceSource = "Nasdaq daily closes rolled up to month-end";
      warnings.push("Price history came from Nasdaq. Dividend-adjusted prices were not available, so the reinvested return matches the price return.");
    }
  }

  const splits = yahoo?.splits ?? [];
  const price = yahoo?.price ?? nasdaq?.price ?? months.at(-1)?.close ?? null;
  const asOf = yahoo?.asOf ?? nasdaq?.asOf ?? months.at(-1)?.date ?? null;
  const previousClose = fundamentals?.previousClose ?? nasdaq?.previousClose ?? null;
  const today = asOf ?? new Date().toISOString().slice(0, 10);

  const actuals = buildActuals(sec, splits, yahoo?.dividends ?? [], today);
  const estimates = mergeEstimates(fundamentals?.estimates ?? [], nasdaqEstimates, fmpEstimates, actuals);
  const years = [...actuals];

  const ocfGrowth = cappedGrowth(seriesCagr(actuals, (row) => row.ocfPerShare));
  const fcfGrowth = cappedGrowth(seriesCagr(actuals, (row) => row.fcfPerShare));
  const revenueGrowth = cappedGrowth(seriesCagr(actuals, (row) => row.revenuePerShare));
  const lastActual = actuals.at(-1) ?? null;
  const lastPositive = (pick: (row: YearRow) => number | null) =>
    [...actuals].reverse().find((row) => {
      const value = pick(row);
      return value != null && value > 0;
    }) ?? null;

  for (const estimate of estimates) {
    const row: YearRow = {
      fyEnd: estimate.fyEnd,
      label: fyLabel(estimate.fyEnd),
      estimate: true,
      gaapEps: estimate.eps,
      operatingEps: estimate.eps,
      ocfPerShare: projectValue(lastPositive((item) => item.ocfPerShare), (item) => item.ocfPerShare, ocfGrowth, estimate.fyEnd),
      fcfPerShare: projectValue(lastPositive((item) => item.fcfPerShare), (item) => item.fcfPerShare, fcfGrowth, estimate.fyEnd),
      revenuePerShare: projectValue(lastPositive((item) => item.revenuePerShare), (item) => item.revenuePerShare, revenueGrowth, estimate.fyEnd),
      dividend: null,
      dividendEstimated: true,
      low: estimate.low,
      high: estimate.high,
      analysts: estimate.analysts,
      eps7d: estimate.eps7d,
      eps30d: estimate.eps30d,
      eps90d: estimate.eps90d,
    };
    years.push(row);
  }

  const indicatedAnnual = fundamentals?.dividendRate ?? nasdaq?.annualDividend ?? null;
  const payoutBase = [...actuals].reverse().find((row) => row.gaapEps != null && row.gaapEps > 0 && row.dividend != null);
  const payout = payoutBase?.gaapEps && payoutBase.dividend != null ? payoutBase.dividend / payoutBase.gaapEps : null;
  const sanePayout = payout != null && payout >= 0 && payout <= 1.25 ? payout : null;
  const lastDividend = [...actuals].reverse().find((row) => row.dividend != null)?.dividend ?? null;
  const raised = indicatedAnnual != null && (lastDividend == null || indicatedAnnual > lastDividend * 1.25);
  const firstEstimateEps = estimates[0]?.eps ?? null;
  for (const row of years) {
    if (!row.estimate || row.gaapEps == null) continue;
    if (raised && indicatedAnnual != null && firstEstimateEps) row.dividend = indicatedAnnual * (row.gaapEps / firstEstimateEps);
    else if (sanePayout != null) row.dividend = sanePayout * row.gaapEps;
    else row.dividend = indicatedAnnual ?? lastDividend;
  }

  if (!sec) warnings.push("Audited annual financials were not loaded from SEC EDGAR. The history is limited to price and estimates.");
  if (estimates.length === 0) warnings.push("No analyst EPS estimates were available, so the chart has no forward years.");

  const historicalGrowth3y = histCagr(actuals, 3);
  const historicalGrowth5y = histCagr(actuals, 5);
  const historicalGrowth10y = histCagr(actuals, 10);
  const analystGrowth = chooseGrowth(fundamentals?.longTermGrowth ?? null, estimates, lastActual, historicalGrowth3y);

  const derivedTtm = sec
    ? deriveTtmEps(
        sec.quarters.map((quarter) => ({ end: quarter.end, value: adjustEps(quarter.value, quarter.filed, splits) })),
        sec.annual
          .filter((row) => row.gaapEps)
          .map((row) => ({ end: row.fyEnd, value: adjustEps(row.gaapEps!.val, row.gaapEps!.filed, splits) })),
      )
    : null;
  let ttmEps = fundamentals?.trailingEps ?? null;
  let ttmEpsSource = ttmEps != null ? "Trailing twelve-month diluted EPS from the market feed" : null;
  if (ttmEps == null && derivedTtm != null) {
    ttmEps = derivedTtm;
    ttmEpsSource = "Sum of the last four fiscal quarters in SEC filings";
  } else if (ttmEps != null && derivedTtm != null && Math.abs(ttmEps - derivedTtm) / Math.max(Math.abs(ttmEps), 0.01) > 0.15) {
    warnings.push(
      `Trailing EPS from the market feed is ${ttmEps.toFixed(2)}. The last four SEC quarters sum to ${derivedTtm.toFixed(2)}. The Graham panel starts from the market-feed figure.`,
    );
  }

  const sharesNow = sec?.sharesOutstanding
    ? adjustShares(sec.sharesOutstanding.val, sec.sharesOutstanding.filed, splits)
    : fundamentals?.shares ?? null;
  const marketCap = price != null && sharesNow != null && sharesNow > 0
    ? price * sharesNow
    : fundamentals?.marketCap ?? nasdaq?.marketCap ?? null;
  const vendorDebt = fundamentals?.totalDebt ?? null;
  const vendorCash = fundamentals?.totalCash ?? null;
  const secDebt = sec?.ltDebt != null || sec?.leases != null ? (sec?.ltDebt ?? 0) + (sec?.leases ?? 0) : null;
  const secCash = sec?.cash != null || sec?.marketableSecurities != null ? (sec?.cash ?? 0) + (sec?.marketableSecurities ?? 0) : null;
  const debt = vendorDebt ?? secDebt;
  const cash = vendorCash ?? secCash;
  const enterpriseValue = fundamentals?.enterpriseValue
    ?? (marketCap != null && debt != null && cash != null ? marketCap + debt - cash : null);
  const capitalDebt = secDebt;
  const ltDebtToCapital = capitalDebt != null && sec?.equity != null && capitalDebt + sec.equity > 0
    ? capitalDebt / (capitalDebt + sec.equity)
    : null;

  const indicated = fundamentals?.dividendRate ?? nasdaq?.annualDividend ?? trailingDividends(yahoo?.dividends ?? [], asOf);
  const dividendYield = price != null && price > 0 && indicated != null ? indicated / price : null;
  const streak = consecutiveDividendStats(actuals.map((row) => ({ value: row.dividend })));
  const operatingYears = actuals.filter((row) => row.operatingEps != null && row.operatingEps > 0).length;
  const defaultMetric: MetricId = operatingYears >= 4 ? "operating" : "gaap";

  if (!yields.primary) {
    warnings.push(
      "The AAA corporate yield could not be fetched. Enter it in the Graham panel. A free FRED_API_KEY from fred.stlouisfed.org lets the app read series AAA and the ICE BofA AAA effective yield.",
    );
  }

  const estimateSource = [
    fundamentals?.estimates?.length ? "Yahoo Finance" : null,
    nasdaqEstimates.length ? "Nasdaq" : null,
    fmpEstimates.length ? "Financial Modeling Prep" : null,
  ].filter(Boolean).join(", ") || "None";

  if (price == null && years.length === 0) return null;

  const change = price != null && previousClose != null ? price - previousClose : null;
  const benchmarkQuote = symbol === "SPY" ? yahoo : spy;

  return {
    symbol,
    name: yahoo?.name || nasdaq?.name || sec?.name || symbol,
    exchange: yahoo?.exchange || nasdaq?.exchange || sec?.exchange || null,
    country: fundamentals?.country || sec?.country || null,
    sector: nasdaq?.sector || fundamentals?.sector || null,
    industry: nasdaq?.industry || fundamentals?.industry || sec?.sicDescription || null,
    sic: sec?.sicDescription ?? null,
    type: nasdaq?.type || instrumentLabel(yahoo?.instrument ?? null),
    currency: yahoo?.currency || "USD",
    price,
    previousClose,
    change,
    changePercent: change != null && previousClose ? change / previousClose : null,
    asOf,
    marketCap,
    enterpriseValue,
    ltDebtToCapital,
    shares: sharesNow,
    ttmEps,
    ttmEpsSource,
    indicatedDividend: indicated,
    dividendYield,
    consecutiveIncreases: streak.increases,
    consecutivePayments: streak.payments,
    analystGrowth,
    historicalGrowth3y,
    historicalGrowth5y,
    historicalGrowth10y,
    aaa: yields.primary,
    aaaAlt: yields.alt,
    defaultMetric,
    years,
    months,
    dividends: yahoo?.dividends ?? [],
    benchmark: benchmarkQuote && benchmarkQuote.months.length > 1
      ? { symbol: "SPY", name: "S&P 500 (SPY)", months: benchmarkQuote.months, dividends: benchmarkQuote.dividends }
      : null,
    sources: {
      price: priceSource,
      fundamentals: sec ? "SEC EDGAR company facts, split-adjusted with the price feed's split history" : "Not loaded",
      estimates: estimateSource,
      yield: yields.primary ? `${yields.primary.label} (${yields.primary.series}), ${yields.primary.date}` : "Not loaded",
      benchmark: benchmarkQuote ? "SPY via Yahoo Finance" : "Not loaded",
    },
    warnings,
    fetchedAt: new Date().toISOString(),
  };
}

function buildActuals(
  sec: Awaited<ReturnType<typeof getSecData>>,
  splits: SplitEvent[],
  dividends: { date: string; amount: number }[],
  today: string,
): YearRow[] {
  if (!sec) return [];
  const horizon = addDays(today, 45);
  const rows: YearRow[] = [];
  for (const row of sec.annual) {
    if (row.fyEnd > horizon) continue;
    const gaap = filedEps(row.gaapEps, splits);
    const diluted = row.dilutedShares ? adjustShares(row.dilutedShares.val, row.dilutedShares.filed, splits) : null;
    const perShare = (dollars: number | null) =>
      dollars != null && diluted != null && diluted > 0 ? dollars / diluted : null;
    const fcf = row.ocf != null ? row.ocf - (row.capex ?? 0) : null;
    rows.push({
      fyEnd: row.fyEnd,
      label: fyLabel(row.fyEnd),
      estimate: false,
      gaapEps: gaap,
      operatingEps: perShare(row.operatingIncome),
      ocfPerShare: perShare(row.ocf),
      fcfPerShare: perShare(fcf),
      revenuePerShare: perShare(row.revenue),
      dividend: null,
      dividendEstimated: false,
      low: null,
      high: null,
      analysts: null,
      eps7d: null,
      eps30d: null,
      eps90d: null,
    });
  }
  rows.sort((a, b) => a.fyEnd.localeCompare(b.fyEnd));
  const ends = rows.map((row) => row.fyEnd);
  for (const dividend of dividends) {
    const fyEnd = assignFiscalYear(dividend.date, ends);
    const row = rows.find((item) => item.fyEnd === fyEnd);
    if (!row) continue;
    row.dividend = (row.dividend ?? 0) + dividend.amount;
  }
  return rows;
}

function filedEps(fact: FiledNumber | null, splits: SplitEvent[]): number | null {
  if (!fact) return null;
  return adjustEps(fact.val, fact.filed, splits);
}

function assignFiscalYear(date: string, fyEnds: string[]): string | null {
  for (let i = 0; i < fyEnds.length; i++) {
    const start = i === 0 ? "1900-01-01" : fyEnds[i - 1];
    if (date > start && date <= fyEnds[i]) return fyEnds[i];
  }
  return null;
}

type DraftEstimate = YahooEstimate;

function mergeEstimates(
  yahoo: YahooEstimate[],
  nasdaq: { fyEnd: string; eps: number; low: number | null; high: number | null; analysts: number | null }[],
  fmp: { fyEnd: string; eps: number; low: number | null; high: number | null; analysts: number | null }[],
  actuals: YearRow[],
): DraftEstimate[] {
  const byMonth = new Map<string, DraftEstimate>();
  const put = (row: DraftEstimate, preferred: boolean) => {
    const key = row.fyEnd.slice(0, 7);
    const prev = byMonth.get(key);
    if (!prev) {
      byMonth.set(key, row);
      return;
    }
    const useNew = preferred || (row.analysts ?? 0) > (prev.analysts ?? 0);
    byMonth.set(key, {
      fyEnd: useNew ? row.fyEnd : prev.fyEnd,
      eps: useNew ? row.eps : prev.eps,
      low: row.low ?? prev.low,
      high: row.high ?? prev.high,
      analysts: Math.max(row.analysts ?? 0, prev.analysts ?? 0) || null,
      eps7d: row.eps7d ?? prev.eps7d,
      eps30d: row.eps30d ?? prev.eps30d,
      eps90d: row.eps90d ?? prev.eps90d,
    });
  };
  for (const row of fmp) put({ ...row, eps7d: null, eps30d: null, eps90d: null }, false);
  for (const row of nasdaq) put({ ...row, eps7d: null, eps30d: null, eps90d: null }, false);
  for (const row of yahoo) put(row, true);
  const lastKey = actuals.at(-1)?.fyEnd.slice(0, 7) ?? "";
  return [...byMonth.values()]
    .filter((row) => row.fyEnd.slice(0, 7) > lastKey && row.eps > 0)
    .sort((a, b) => a.fyEnd.localeCompare(b.fyEnd));
}

function chooseGrowth(
  longTerm: number | null,
  estimates: DraftEstimate[],
  lastActual: YearRow | null,
  historical3y: number | null,
): GrowthEstimate | null {
  if (longTerm != null && longTerm > -0.8 && longTerm < 3) {
    return { rate: longTerm, kind: "analyst-5y", label: "Analyst long-term growth estimate (next 5 years)" };
  }
  if (estimates.length >= 2) {
    const first = estimates[0];
    const last = estimates[estimates.length - 1];
    const years = yearFrac(first.fyEnd, last.fyEnd);
    const rate = cagr(first.eps, last.eps, years);
    if (rate != null && years >= 1) {
      return {
        rate,
        kind: "analyst-path",
        label: `Annualized from analyst EPS estimates, ${fyLabel(first.fyEnd)} to ${fyLabel(last.fyEnd)} (${years.toFixed(1)} years)`,
      };
    }
  }
  if (estimates.length === 1 && lastActual?.gaapEps != null && lastActual.gaapEps > 0) {
    const years = yearFrac(lastActual.fyEnd, estimates[0].fyEnd);
    const rate = cagr(lastActual.gaapEps, estimates[0].eps, years);
    if (rate != null && years >= 0.75) {
      return {
        rate,
        kind: "analyst-path",
        label: `Analyst consensus versus the last reported year (${fyLabel(estimates[0].fyEnd)})`,
      };
    }
  }
  if (historical3y != null) {
    return { rate: historical3y, kind: "historical-3y", label: "3-year historical EPS growth (no analyst estimate)" };
  }
  return null;
}

function histCagr(rows: YearRow[], yearsBack: number): number | null {
  const window = growthWindow(rows, yearsBack, (row) => row.gaapEps);
  if (!window) return null;
  return cagr(window.base, window.last, window.span);
}

function seriesCagr(rows: YearRow[], pick: (row: YearRow) => number | null): number | null {
  for (const yearsBack of [5, 3]) {
    const window = growthWindow(rows, yearsBack, pick);
    if (window) return cagr(window.base, window.last, window.span);
  }
  return null;
}

function growthWindow(
  rows: YearRow[],
  yearsBack: number,
  pick: (row: YearRow) => number | null,
): { base: number; last: number; span: number } | null {
  const actual = rows.filter((row) => !row.estimate && (pick(row) ?? 0) > 0);
  if (actual.length < 2) return null;
  const lastRow = actual[actual.length - 1];
  const last = pick(lastRow);
  if (last == null) return null;
  let best: YearRow | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const row of actual.slice(0, -1)) {
    const dist = Math.abs(yearFrac(row.fyEnd, lastRow.fyEnd) - yearsBack);
    if (dist < bestDist) {
      bestDist = dist;
      best = row;
    }
  }
  if (!best) return null;
  const span = yearFrac(best.fyEnd, lastRow.fyEnd);
  const base = pick(best);
  if (base == null || Math.abs(span - yearsBack) > 0.8) return null;
  return { base, last, span };
}

function cappedGrowth(rate: number | null): number | null {
  if (rate == null) return null;
  return Math.max(-0.5, Math.min(0.8, rate));
}

function projectValue(
  base: YearRow | null,
  pick: (row: YearRow) => number | null,
  growth: number | null,
  fyEnd: string,
): number | null {
  if (!base) return null;
  const value = pick(base);
  if (value == null || !(value > 0)) return null;
  const years = yearFrac(base.fyEnd, fyEnd);
  if (!(years > 0)) return null;
  return value * (1 + (growth ?? 0)) ** years;
}

function trailingDividends(dividends: { date: string; amount: number }[], asOf: string | null): number | null {
  if (!asOf) return null;
  const start = addYears(asOf, -1);
  const sum = dividends.filter((div) => div.date > start && div.date <= asOf).reduce((total, div) => total + div.amount, 0);
  return sum > 0 ? sum : null;
}

function instrumentLabel(instrument: string | null): string | null {
  if (!instrument) return null;
  if (instrument === "EQUITY") return "Common stock";
  if (instrument === "ETF") return "ETF";
  return instrument;
}
