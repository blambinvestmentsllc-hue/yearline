import { cacheThrough } from "../cache";
import { unixToNYDate, type SplitEvent } from "../finance";
import { fetchJson, fetchOk } from "../http";
import type { DividendEvent, MonthBar } from "../types";

export type YahooQuote = {
  symbol: string;
  name: string | null;
  currency: string | null;
  exchange: string | null;
  instrument: string | null;
  price: number | null;
  asOf: string | null;
  months: MonthBar[];
  dividends: DividendEvent[];
  splits: SplitEvent[];
};

export type YahooFundamentals = {
  trailingEps: number | null;
  forwardEps: number | null;
  previousClose: number | null;
  marketCap: number | null;
  enterpriseValue: number | null;
  shares: number | null;
  totalDebt: number | null;
  totalCash: number | null;
  dividendRate: number | null;
  sector: string | null;
  industry: string | null;
  country: string | null;
  longTermGrowth: number | null;
  estimates: YahooEstimate[];
};

export type YahooEstimate = {
  fyEnd: string;
  eps: number;
  low: number | null;
  high: number | null;
  analysts: number | null;
  eps7d: number | null;
  eps30d: number | null;
  eps90d: number | null;
};

const CHART = "https://query2.finance.yahoo.com/v8/finance/chart";

export async function getYahooQuote(symbol: string): Promise<YahooQuote | null> {
  const yahooSymbol = toYahooSymbol(symbol);
  try {
    return await cacheThrough(`yahoo:chart:${yahooSymbol}`, 15 * 60 * 1000, () => loadChart(yahooSymbol));
  } catch {
    return null;
  }
}

async function loadChart(symbol: string): Promise<YahooQuote> {
  const url = `${CHART}/${encodeURIComponent(symbol)}?interval=1mo&range=max&events=div%7Csplit&includeAdjustedClose=true`;
  const json = await fetchJson<YahooChart>(url, { timeoutMs: 20000 });
  const result = json.chart?.result?.[0];
  if (!result) throw new Error("Yahoo chart returned no result");
  const timestamps = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const adj = result.indicators?.adjclose?.[0]?.adjclose ?? [];
  const months: MonthBar[] = [];
  timestamps.forEach((stamp, index) => {
    const close = closes[index];
    if (close == null || !Number.isFinite(close)) return;
    const adjClose = adj[index];
    months.push({
      date: unixToNYDate(stamp),
      close,
      adjClose: adjClose != null && Number.isFinite(adjClose) ? adjClose : close,
    });
  });
  months.sort((a, b) => a.date.localeCompare(b.date));
  const dividends = Object.values(result.events?.dividends ?? {})
    .map((div) => ({ date: unixToNYDate(div.date), amount: div.amount }))
    .filter((div) => div.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const splits = Object.values(result.events?.splits ?? {})
    .map((split) => ({
      date: unixToNYDate(split.date),
      ratio: split.denominator ? split.numerator / split.denominator : 0,
    }))
    .filter((split) => split.ratio > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const meta = result.meta ?? {};
  return {
    symbol,
    name: meta.longName || meta.shortName || null,
    currency: meta.currency ?? "USD",
    exchange: meta.fullExchangeName || meta.exchangeName || null,
    instrument: meta.instrumentType ?? null,
    price: typeof meta.regularMarketPrice === "number" ? meta.regularMarketPrice : months.at(-1)?.close ?? null,
    asOf: typeof meta.regularMarketTime === "number" ? unixToNYDate(meta.regularMarketTime) : months.at(-1)?.date ?? null,
    months,
    dividends,
    splits,
  };
}

export async function getYahooFundamentals(symbol: string): Promise<YahooFundamentals | null> {
  const yahooSymbol = toYahooSymbol(symbol);
  try {
    return await cacheThrough(`yahoo:fund:${yahooSymbol}`, 6 * 60 * 60 * 1000, () => loadFundamentals(yahooSymbol));
  } catch {
    return null;
  }
}

async function loadFundamentals(symbol: string): Promise<YahooFundamentals> {
  const session = await yahooSession();
  if (!session) throw new Error("Yahoo session unavailable");
  const modules = "earningsTrend,defaultKeyStatistics,financialData,assetProfile,summaryDetail";
  const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(session.crumb)}`;
  const json = await fetchJson<YahooSummary>(url, {
    timeoutMs: 20000,
    headers: { cookie: session.cookie },
  });
  const result = json.quoteSummary?.result?.[0];
  if (!result) throw new Error("Yahoo quote summary returned no result");
  const stats = result.defaultKeyStatistics ?? {};
  const financial = result.financialData ?? {};
  const summary = result.summaryDetail ?? {};
  const profile = result.assetProfile ?? {};
  const estimates: YahooEstimate[] = [];
  let longTermGrowth: number | null = null;
  for (const row of result.earningsTrend?.trend ?? []) {
    const period = String(row.period ?? "");
    if (period === "+5y") {
      const growth = num(row.growth);
      if (growth != null) longTermGrowth = growth;
    }
    if (!/^[+]?\d*y$/.test(period) && period !== "0y") continue;
    const end = typeof row.endDate === "string" ? row.endDate.slice(0, 10) : null;
    const eps = num(row.earningsEstimate?.avg);
    if (!end || eps == null) continue;
    const trend = row.epsTrend ?? {};
    estimates.push({
      fyEnd: end,
      eps,
      low: num(row.earningsEstimate?.low),
      high: num(row.earningsEstimate?.high),
      analysts: num(row.earningsEstimate?.numberOfAnalysts),
      eps7d: num(trend["7daysAgo"]),
      eps30d: num(trend["30daysAgo"]),
      eps90d: num(trend["90daysAgo"]),
    });
  }
  estimates.sort((a, b) => a.fyEnd.localeCompare(b.fyEnd));
  return {
    trailingEps: num(stats.trailingEps),
    forwardEps: num(stats.forwardEps),
    previousClose: num(summary.previousClose),
    marketCap: num(summary.marketCap),
    enterpriseValue: num(stats.enterpriseValue),
    shares: num(stats.sharesOutstanding),
    totalDebt: num(financial.totalDebt),
    totalCash: num(financial.totalCash),
    dividendRate: num(summary.dividendRate) ?? num(stats.dividendRate),
    sector: text(profile.sector),
    industry: text(profile.industry),
    country: text(profile.country),
    longTermGrowth,
    estimates,
  };
}

let sessionCache: { cookie: string; crumb: string; exp: number } | null = null;

async function yahooSession(): Promise<{ cookie: string; crumb: string } | null> {
  if (sessionCache && sessionCache.exp > Date.now()) return sessionCache;
  const gate = await fetchOk("https://fc.yahoo.com", { redirect: "manual", timeoutMs: 10000 });
  const cookies = typeof gate.headers.getSetCookie === "function" ? gate.headers.getSetCookie() : [];
  const cookie = cookies.map((item) => item.split(";")[0]).filter(Boolean).join("; ");
  if (!cookie) return null;
  const crumbRes = await fetchOk("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: { cookie },
    timeoutMs: 10000,
  });
  if (!crumbRes.ok) return null;
  const crumb = (await crumbRes.text()).trim();
  if (!crumb || crumb.includes("{") || crumb.includes("<")) return null;
  sessionCache = { cookie, crumb, exp: Date.now() + 30 * 60 * 1000 };
  return sessionCache;
}

export function toYahooSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\./g, "-");
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object" && "raw" in value) {
    const raw = (value as { raw?: unknown }).raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  }
  return null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

type YahooChart = {
  chart?: {
    result?: Array<{
      meta?: {
        currency?: string;
        longName?: string;
        shortName?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        instrumentType?: string;
        regularMarketPrice?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{ close?: Array<number | null> }>;
        adjclose?: Array<{ adjclose?: Array<number | null> }>;
      };
      events?: {
        dividends?: Record<string, { amount: number; date: number }>;
        splits?: Record<string, { date: number; numerator: number; denominator: number }>;
      };
    }>;
  };
};

type YahooSummary = {
  quoteSummary?: {
    result?: Array<{
      earningsTrend?: { trend?: Array<Record<string, unknown> & {
        period?: string;
        endDate?: string;
        growth?: unknown;
        earningsEstimate?: Record<string, unknown>;
        epsTrend?: Record<string, unknown>;
      }> };
      defaultKeyStatistics?: Record<string, unknown>;
      financialData?: Record<string, unknown>;
      summaryDetail?: Record<string, unknown>;
      assetProfile?: Record<string, unknown>;
    }>;
  };
};
