export const METRICS = [
  { id: "operating", label: "Operating earnings", hint: "Operating income divided by diluted shares" },
  { id: "gaap", label: "GAAP diluted EPS", hint: "Audited diluted earnings per share" },
  { id: "ocf", label: "Operating cash flow", hint: "Cash from operations per share" },
  { id: "fcf", label: "Free cash flow", hint: "Operating cash flow minus capital spending, per share" },
  { id: "revenue", label: "Revenue", hint: "Revenue per diluted share" },
  { id: "dividend", label: "Dividends", hint: "Dividends per share" },
] as const;

export type MetricId = (typeof METRICS)[number]["id"];

export const RANGES = ["MAX", "20Y", "15Y", "10Y", "7Y", "5Y", "4Y", "3Y", "2Y", "1Y"] as const;
export type RangeId = (typeof RANGES)[number];

export type MonthBar = { date: string; close: number; adjClose: number };
export type DividendEvent = { date: string; amount: number };

export type YearRow = {
  fyEnd: string;
  label: string;
  estimate: boolean;
  gaapEps: number | null;
  operatingEps: number | null;
  ocfPerShare: number | null;
  fcfPerShare: number | null;
  revenuePerShare: number | null;
  dividend: number | null;
  dividendEstimated: boolean;
  low: number | null;
  high: number | null;
  analysts: number | null;
  eps7d: number | null;
  eps30d: number | null;
  eps90d: number | null;
};

export type GrowthEstimate = {
  rate: number;
  label: string;
  kind: "analyst-5y" | "analyst-path" | "historical-3y";
};

export type AaaYield = {
  value: number;
  date: string;
  series: string;
  label: string;
};

export type CompanyReport = {
  symbol: string;
  name: string;
  exchange: string | null;
  country: string | null;
  sector: string | null;
  industry: string | null;
  sic: string | null;
  type: string | null;
  currency: string;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  asOf: string | null;
  marketCap: number | null;
  enterpriseValue: number | null;
  ltDebtToCapital: number | null;
  shares: number | null;
  ttmEps: number | null;
  ttmEpsSource: string | null;
  indicatedDividend: number | null;
  dividendYield: number | null;
  consecutiveIncreases: number;
  consecutivePayments: number;
  analystGrowth: GrowthEstimate | null;
  historicalGrowth3y: number | null;
  historicalGrowth5y: number | null;
  historicalGrowth10y: number | null;
  aaa: AaaYield | null;
  aaaAlt: AaaYield | null;
  defaultMetric: MetricId;
  years: YearRow[];
  months: MonthBar[];
  dividends: DividendEvent[];
  benchmark: {
    symbol: string;
    name: string;
    months: MonthBar[];
    dividends: DividendEvent[];
  } | null;
  sources: {
    price: string;
    fundamentals: string;
    estimates: string;
    yield: string;
    benchmark: string;
  };
  warnings: string[];
  fetchedAt: string;
};

export function metricValue(row: YearRow, metric: MetricId): number | null {
  switch (metric) {
    case "operating":
      return row.operatingEps;
    case "gaap":
      return row.gaapEps;
    case "ocf":
      return row.ocfPerShare;
    case "fcf":
      return row.fcfPerShare;
    case "revenue":
      return row.revenuePerShare;
    case "dividend":
      return row.dividend;
  }
}

export function metricMeta(metric: MetricId): (typeof METRICS)[number] {
  return METRICS.find((item) => item.id === metric) ?? METRICS[0];
}
