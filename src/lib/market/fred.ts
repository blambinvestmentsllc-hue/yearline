import { cacheGet, cacheSet } from "../cache";
import { fetchJson, fetchText } from "../http";
import type { AaaYield } from "../types";

const SERIES = [
  {
    id: "BAMLC0A1CAAAEY",
    label: "ICE BofA AAA US Corporate Index effective yield",
  },
  {
    id: "AAA",
    label: "Moody's Seasoned Aaa corporate bond yield",
  },
] as const;

export async function getAaaYields(): Promise<{ primary: AaaYield | null; alt: AaaYield | null }> {
  const loaded = await Promise.all(SERIES.map((series) => loadSeries(series.id, series.label)));
  const [effective, seasoned] = loaded;
  if (effective && seasoned) return { primary: effective, alt: seasoned };
  const only = effective ?? seasoned;
  return { primary: only, alt: null };
}

async function loadSeries(id: string, label: string): Promise<AaaYield | null> {
  const key = `fred:${id}`;
  const hit = cacheGet<AaaYield | null>(key);
  if (hit !== undefined) return hit;
  try {
    const point = (await fromApi(id)) ?? (await fromCsv(id));
    if (!point) return cacheSet(key, null, 10 * 60 * 1000);
    return cacheSet(key, { value: point.value, date: point.date, series: id, label }, 12 * 60 * 60 * 1000);
  } catch {
    return cacheSet(key, null, 10 * 60 * 1000);
  }
}

async function fromApi(id: string): Promise<{ date: string; value: number } | null> {
  const key = process.env.FRED_API_KEY;
  if (!key) return null;
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${encodeURIComponent(key)}&file_type=json&sort_order=desc&limit=8`;
  const json = await fetchJson<{ observations?: { date: string; value: string }[] }>(url, { timeoutMs: 8000 });
  for (const row of json.observations ?? []) {
    const value = Number(row.value);
    if (row.value !== "." && Number.isFinite(value)) return { date: row.date, value };
  }
  return null;
}

async function fromCsv(id: string): Promise<{ date: string; value: number } | null> {
  const { text } = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { timeoutMs: 8000 });
  const lines = text.trim().split(/\r?\n/).slice(1).reverse();
  for (const line of lines) {
    const [date, raw] = line.split(",");
    const value = Number(raw);
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value)) return { date, value };
  }
  return null;
}
