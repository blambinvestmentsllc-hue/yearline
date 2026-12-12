import { cacheThrough } from "../cache";
import { fetchJson } from "../http";
import type { MonthBar } from "../types";

export type NasdaqSnapshot = {
  name: string | null;
  exchange: string | null;
  sector: string | null;
  industry: string | null;
  type: string | null;
  price: number | null;
  previousClose: number | null;
  marketCap: number | null;
  annualDividend: number | null;
  asOf: string | null;
};

export type NasdaqEstimate = {
  fyEnd: string;
  eps: number;
  low: number | null;
  high: number | null;
  analysts: number | null;
};

const HEADERS = { accept: "application/json" };

export async function getNasdaqSnapshot(symbol: string): Promise<NasdaqSnapshot | null> {
  try {
    return await cacheThrough(`nasdaq:snap:${symbol}`, 15 * 60 * 1000, async () => {
      const [info, summary] = await Promise.all([
        fetchJson<NasdaqInfo>(`https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/info?assetclass=stocks`, {
          headers: HEADERS,
          timeoutMs: 15000,
        }).catch(() => null),
        fetchJson<NasdaqSummary>(`https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/summary?assetclass=stocks`, {
          headers: HEADERS,
          timeoutMs: 15000,
        }).catch(() => null),
      ]);
      const primary = info?.data?.primaryData;
      const fields = summary?.data?.summaryData ?? {};
      return {
        name: info?.data?.companyName ?? null,
        exchange: valueOf(fields.Exchange) || info?.data?.exchange || null,
        sector: valueOf(fields.Sector),
        industry: valueOf(fields.Industry),
        type: info?.data?.stockType ?? null,
        price: money(primary?.lastSalePrice),
        previousClose: money(valueOf(fields.PreviousClose)),
        marketCap: money(valueOf(fields.MarketCap)),
        annualDividend: money(valueOf(fields.AnnualizedDividend)),
        asOf: primary?.lastTradeTimestamp ? normalizeNasdaqTimestamp(primary.lastTradeTimestamp) : null,
      };
    });
  } catch {
    return null;
  }
}

export async function getNasdaqEstimates(symbol: string): Promise<NasdaqEstimate[]> {
  try {
    return await cacheThrough(`nasdaq:est:${symbol}`, 6 * 60 * 60 * 1000, async () => {
      const json = await fetchJson<NasdaqForecast>(
        `https://api.nasdaq.com/api/analyst/${encodeURIComponent(symbol)}/earnings-forecast`,
        { headers: HEADERS, timeoutMs: 15000 },
      );
      const rows = json.data?.yearlyForecast?.rows ?? [];
      return rows
        .map((row) => {
          const fyEnd = fiscalEnd(row.fiscalEnd);
          const eps = typeof row.consensusEPSForecast === "number" ? row.consensusEPSForecast : Number(row.consensusEPSForecast);
          if (!fyEnd || !Number.isFinite(eps)) return null;
          return {
            fyEnd,
            eps,
            low: finite(row.lowEPSForecast),
            high: finite(row.highEPSForecast),
            analysts: finite(row.noOfEstimates),
          };
        })
        .filter((row): row is NasdaqEstimate => row != null)
        .sort((a, b) => a.fyEnd.localeCompare(b.fyEnd));
    });
  } catch {
    return [];
  }
}

/** Daily closes rolled up to month-end. Used when the Yahoo chart is unavailable. */
export async function getNasdaqMonths(symbol: string): Promise<MonthBar[]> {
  try {
    return await cacheThrough(`nasdaq:months:${symbol}`, 6 * 60 * 60 * 1000, () => loadMonths(symbol));
  } catch {
    return [];
  }
}

async function loadMonths(symbol: string): Promise<MonthBar[]> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const limit = 300;
  const daily: { date: string; close: number }[] = [];
  for (let page = 0; page < 8; page++) {
    const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/historical?assetclass=stocks&fromdate=2006-01-01&todate=${today}&limit=${limit}&offset=${page * limit}`;
    const json = await fetchJson<NasdaqHistory>(url, { headers: HEADERS, timeoutMs: 20000 });
    const rows = json.data?.tradesTable?.rows ?? [];
    for (const row of rows) {
      const date = slashDate(row.date);
      const close = money(row.close);
      if (date && close != null) daily.push({ date, close });
    }
    if (rows.length < limit) break;
  }
  const byMonth = new Map<string, { date: string; close: number }>();
  for (const bar of daily) {
    const key = bar.date.slice(0, 7);
    const prev = byMonth.get(key);
    if (!prev || bar.date > prev.date) byMonth.set(key, bar);
  }
  return [...byMonth.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((bar) => ({ date: bar.date, close: bar.close, adjClose: bar.close }));
}

function valueOf(field: unknown): string | null {
  if (typeof field === "string") return field;
  if (field && typeof field === "object" && "value" in field) {
    const value = (field as { value?: unknown }).value;
    return typeof value === "string" ? value : null;
  }
  return null;
}

function money(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = value.replace(/[$,]/g, "").trim();
  if (!text || text === "N/A" || text === "--") return null;
  const match = text.match(/^(-?\d+(?:\.\d+)?)([KMBT])?$/i);
  if (!match) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[match[2]?.toUpperCase() ?? ""] ?? 1;
  return Number(match[1]) * mult;
}

function finite(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function slashDate(value: string | undefined): string | null {
  const match = value?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

function fiscalEnd(value: string | undefined): string | null {
  const match = value?.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return null;
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const index = months.indexOf(match[1].slice(0, 3).toLowerCase());
  if (index < 0) return null;
  const year = Number(match[2]);
  const day = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return `${year}-${String(index + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeNasdaqTimestamp(value: string): string | null {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(parsed));
}

type NasdaqInfo = {
  data?: {
    companyName?: string;
    exchange?: string;
    stockType?: string;
    primaryData?: { lastSalePrice?: string; lastTradeTimestamp?: string };
  };
};

type NasdaqSummary = {
  data?: { summaryData?: Record<string, unknown> };
};

type NasdaqForecast = {
  data?: {
    yearlyForecast?: {
      rows?: Array<{
        fiscalEnd?: string;
        consensusEPSForecast?: number | string;
        lowEPSForecast?: number | string;
        highEPSForecast?: number | string;
        noOfEstimates?: number | string;
      }>;
    };
  };
};

type NasdaqHistory = {
  data?: { tradesTable?: { rows?: Array<{ date?: string; close?: string }> } };
};
