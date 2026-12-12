import { cacheThrough } from "../cache";
import { fetchJson, SEC_UA } from "../http";

export type FiledNumber = { val: number; filed: string };

export type SecAnnual = {
  fyEnd: string;
  gaapEps: FiledNumber | null;
  operatingIncome: number | null;
  ocf: number | null;
  capex: number | null;
  revenue: number | null;
  dilutedShares: FiledNumber | null;
};

export type SecQuarter = { end: string; value: number; filed: string };

export type SecData = {
  cik: string;
  name: string;
  sic: string | null;
  sicDescription: string | null;
  country: string | null;
  exchange: string | null;
  annual: SecAnnual[];
  quarters: SecQuarter[];
  sharesOutstanding: (FiledNumber & { asOf: string }) | null;
  ltDebt: number | null;
  leases: number | null;
  equity: number | null;
  cash: number | null;
  marketableSecurities: number | null;
  balanceAsOf: string | null;
};

const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "),
);

export async function getSecData(symbol: string): Promise<SecData | null> {
  try {
    return await cacheThrough(`sec:${symbol}`, 12 * 60 * 60 * 1000, () => loadSec(symbol));
  } catch {
    return null;
  }
}

async function loadSec(symbol: string): Promise<SecData> {
  const hit = await resolveTicker(symbol);
  if (!hit) throw new Error(`No SEC company for ${symbol}`);
  const cik = String(hit.cik).padStart(10, "0");
  const headers = { "user-agent": SEC_UA, accept: "application/json" };
  const [facts, submissions] = await Promise.all([
    fetchJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
      ua: SEC_UA,
      headers,
      timeoutMs: 30000,
    }),
    fetchJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`, {
      ua: SEC_UA,
      headers,
      timeoutMs: 20000,
    }).catch(() => null),
  ]);
  const gaap = facts.facts?.["us-gaap"] ?? {};
  const dei = facts.facts?.dei ?? {};
  const eps = annualFlow(unit(gaap.EarningsPerShareDiluted, ["USD/shares", "USD"]));
  const shares = annualFlow(unit(gaap.WeightedAverageNumberOfDilutedSharesOutstanding, ["shares"]));
  const operating = annualFlow(unit(gaap.OperatingIncomeLoss, ["USD"]));
  const ocf = annualFlow(unit(gaap.NetCashProvidedByUsedInOperatingActivities, ["USD"]));
  const capexPpe = annualFlow(unit(gaap.PaymentsToAcquirePropertyPlantAndEquipment, ["USD"]));
  const capexOther = annualFlow(unit(gaap.PaymentsToAcquireProductiveAssets, ["USD"]));
  const revenueNew = annualFlow(unit(gaap.RevenueFromContractWithCustomerExcludingAssessedTax, ["USD"]));
  const revenueOld = annualFlow(unit(gaap.Revenues, ["USD"]));
  const ends = new Set<string>([
    ...eps.keys(),
    ...shares.keys(),
    ...operating.keys(),
    ...ocf.keys(),
    ...capexPpe.keys(),
    ...capexOther.keys(),
    ...revenueNew.keys(),
    ...revenueOld.keys(),
  ]);
  const annual: SecAnnual[] = [...ends].sort().map((fyEnd) => ({
    fyEnd,
    gaapEps: filed(eps.get(fyEnd)),
    operatingIncome: operating.get(fyEnd)?.val ?? null,
    ocf: ocf.get(fyEnd)?.val ?? null,
    capex: absoluteOrNull(capexOther.get(fyEnd)?.val ?? capexPpe.get(fyEnd)?.val),
    revenue: revenueNew.get(fyEnd)?.val ?? revenueOld.get(fyEnd)?.val ?? null,
    dilutedShares: filed(shares.get(fyEnd)),
  }));
  const state = submissions?.stateOfIncorporation ?? "";
  const sharesOut = latestInstant(unit(dei.EntityCommonStockSharesOutstanding, ["shares"]))
    ?? latestInstant(unit(gaap.CommonStockSharesOutstanding, ["shares"]));
  const debt = latestInstant(unit(gaap.LongTermDebt, ["USD"])) ?? latestInstant(unit(gaap.LongTermDebtNoncurrent, ["USD"]));
  const leases = latestInstant(unit(gaap.OperatingLeaseLiability, ["USD"]));
  const equity = latestInstant(unit(gaap.StockholdersEquity, ["USD"]));
  const cash = latestInstant(unit(gaap.CashAndCashEquivalentsAtCarryingValue, ["USD"]));
  const bills = latestInstant(unit(gaap.MarketableSecuritiesCurrent, ["USD"]));
  return {
    cik,
    name: submissions?.name || facts.entityName || hit.title,
    sic: submissions?.sic ?? null,
    sicDescription: submissions?.sicDescription ?? null,
    country: US_STATES.has(state) ? "United States" : null,
    exchange: submissions?.exchanges?.[0] ?? null,
    annual: annual.filter((row) => row.gaapEps || row.operatingIncome || row.revenue || row.ocf),
    quarters: quarterlyEps(unit(gaap.EarningsPerShareDiluted, ["USD/shares", "USD"])),
    sharesOutstanding: sharesOut?.val != null && sharesOut.filed && sharesOut.end
      ? { val: sharesOut.val, filed: sharesOut.filed, asOf: sharesOut.end }
      : null,
    ltDebt: debt?.val ?? null,
    leases: leases?.val ?? null,
    equity: equity?.val ?? null,
    cash: cash?.val ?? null,
    marketableSecurities: bills?.end && cash?.end && bills.val != null && Math.abs(Date.parse(bills.end) - Date.parse(cash.end)) < 400 * 86400000
      ? bills.val
      : null,
    balanceAsOf: debt?.end ?? equity?.end ?? cash?.end ?? null,
  };
}

async function resolveTicker(symbol: string): Promise<{ cik: number; title: string } | null> {
  const map = await cacheThrough("sec:tickers", 24 * 60 * 60 * 1000, async () => {
    const json = await fetchJson<Record<string, { cik_str: number; ticker: string; title: string }>>(
      "https://www.sec.gov/files/company_tickers.json",
      { ua: SEC_UA, headers: { "user-agent": SEC_UA, accept: "application/json" }, timeoutMs: 30000 },
    );
    const byTicker = new Map<string, { cik: number; title: string }>();
    for (const row of Object.values(json)) {
      byTicker.set(row.ticker.toUpperCase(), { cik: row.cik_str, title: row.title });
    }
    return byTicker;
  });
  const candidates = [symbol, symbol.replace(/\./g, "-"), symbol.replace(/-/g, ".")];
  for (const candidate of candidates) {
    const hit = map.get(candidate);
    if (hit) return hit;
  }
  return null;
}

type RawFact = { end?: string; val?: number; filed?: string; accn?: string; form?: string; fp?: string; start?: string };
type Concept = { units?: Record<string, RawFact[]> };
type CompanyFacts = { entityName?: string; facts?: { "us-gaap"?: Record<string, Concept>; dei?: Record<string, Concept> } };
type Submissions = { name?: string; sic?: string; sicDescription?: string; stateOfIncorporation?: string; exchanges?: string[] };

function unit(concept: Concept | undefined, preferred: string[]): RawFact[] {
  if (!concept?.units) return [];
  for (const key of preferred) if (concept.units[key]) return concept.units[key];
  return Object.values(concept.units)[0] ?? [];
}

function annualFlow(facts: RawFact[]): Map<string, RawFact> {
  const best = new Map<string, RawFact>();
  for (const fact of facts) {
    if (!fact.end || fact.val == null || !fact.filed || !fact.start) continue;
    if (fact.form !== "10-K" && fact.form !== "10-K/A" && fact.form !== "20-F" && fact.form !== "20-F/A") continue;
    if (fact.fp && fact.fp !== "FY") continue;
    const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000;
    if (days < 300 || days > 380) continue;
    const prev = best.get(fact.end);
    if (!prev || fact.filed > (prev.filed ?? "") || (fact.filed === prev.filed && (fact.accn ?? "") >= (prev.accn ?? ""))) {
      best.set(fact.end, fact);
    }
  }
  return best;
}

function latestInstant(facts: RawFact[]): RawFact | null {
  let best: RawFact | null = null;
  for (const fact of facts) {
    if (!fact.end || fact.val == null || !fact.filed) continue;
    if (fact.start && fact.start !== fact.end) continue;
    if (fact.form && !["10-K", "10-K/A", "10-Q", "10-Q/A", "20-F", "20-F/A"].includes(fact.form)) continue;
    if (!best || fact.end > (best.end ?? "") || (fact.end === best.end && fact.filed >= (best.filed ?? ""))) best = fact;
  }
  return best;
}

function quarterlyEps(facts: RawFact[]): SecQuarter[] {
  const best = new Map<string, RawFact>();
  for (const fact of facts) {
    if (!fact.end || fact.val == null || !fact.filed || !fact.start) continue;
    if (fact.form !== "10-Q" && fact.form !== "10-Q/A" && fact.form !== "10-K" && fact.form !== "10-K/A") continue;
    const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000;
    if (days < 70 || days > 120) continue;
    const prev = best.get(fact.end);
    if (!prev || fact.filed >= (prev.filed ?? "")) best.set(fact.end, fact);
  }
  return [...best.values()]
    .map((fact) => ({ end: fact.end as string, value: fact.val as number, filed: fact.filed as string }))
    .sort((a, b) => a.end.localeCompare(b.end));
}

function absoluteOrNull(value: number | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.abs(value);
}

function filed(fact: RawFact | undefined): FiledNumber | null {
  if (!fact || fact.val == null || !fact.filed) return null;
  return { val: fact.val, filed: fact.filed };
}
