import { cacheThrough } from "../cache";
import { fetchJson } from "../http";

export type FmpEstimate = {
  fyEnd: string;
  eps: number;
  low: number | null;
  high: number | null;
  analysts: number | null;
};

/** Optional analyst estimates. Used only when FMP_API_KEY is set. */
export async function getFmpEstimates(symbol: string): Promise<FmpEstimate[]> {
  const key = process.env.FMP_API_KEY;
  if (!key) return [];
  try {
    return await cacheThrough(`fmp:${symbol}`, 6 * 60 * 60 * 1000, () => load(symbol, key));
  } catch {
    return [];
  }
}

async function load(symbol: string, key: string): Promise<FmpEstimate[]> {
  const stable = `https://financialmodelingprep.com/stable/analyst-estimates?symbol=${encodeURIComponent(symbol)}&period=annual&limit=8&apikey=${encodeURIComponent(key)}`;
  const legacy = `https://financialmodelingprep.com/api/v3/analyst-estimates/${encodeURIComponent(symbol)}?period=annual&limit=8&apikey=${encodeURIComponent(key)}`;
  let rows: unknown = null;
  try {
    rows = await fetchJson<unknown>(stable, { timeoutMs: 15000 });
  } catch {
    rows = await fetchJson<unknown>(legacy, { timeoutMs: 15000 });
  }
  const list = Array.isArray(rows) ? rows : [];
  return list
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const record = row as Record<string, unknown>;
      const fyEnd = typeof record.date === "string" ? record.date.slice(0, 10) : null;
      const eps = numberish(record.estimatedEpsAvg ?? record.estimatedEps);
      if (!fyEnd || eps == null) return null;
      return {
        fyEnd,
        eps,
        low: numberish(record.estimatedEpsLow),
        high: numberish(record.estimatedEpsHigh),
        analysts: numberish(record.numberAnalystEstimatedEps ?? record.numberAnalystsEstimatedEps),
      };
    })
    .filter((row): row is FmpEstimate => row != null)
    .sort((a, b) => a.fyEnd.localeCompare(b.fyEnd));
}

function numberish(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}
