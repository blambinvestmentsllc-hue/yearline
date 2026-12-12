"use client";

import { useEffect, useMemo, useState } from "react";
import { OverlayImport } from "@/components/OverlayImport";
import { computeGraham, emptyGrahamDraft, grahamDraftKey, GrahamPanel, type GrahamDraft } from "@/components/GrahamPanel";
import { ValuationChart, type ChartArea, type ChartPoint, type ChartSeries } from "@/components/ValuationChart";
import { YearTable } from "@/components/YearTable";
import {
  blendedValuation,
  cagr,
  corridorMultiples,
  fairValueMultiple,
  growthOf,
  normalMultiple,
  priceAsOf,
  windowCutoff,
  yearFrac,
  yoyChange,
  addYears,
} from "@/lib/finance";
import { formatCompact, formatEps, formatMultiple, formatPct, formatPrice, formatSignedPct } from "@/lib/format";
import { overlayValueForYear, type OverlaySeries } from "@/lib/overlay";
import { METRICS, metricMeta, metricValue, RANGES, type CompanyReport, type MetricId, type YearRow } from "@/lib/types";

type Tab = "summary" | "performance" | "forecast";
type ForecastTab = "estimates" | "normal" | "lt" | "cagr" | "custom";
type DrawnOverlay = OverlaySeries & { enabled: boolean; color: string };

const OVERLAY_COLORS = ["#7c3aed", "#db2777", "#0891b2", "#b45309", "#4d7c0f", "#be123c"];
const FAN_COLORS = ["#2f6fed", "#4aa3e8", "#1f9d6a", "#e8872a", "#d4534a", "#7c3aed"];

export function TickerWorkspace({ report }: { report: CompanyReport }) {
  const [tab, setTab] = useState<Tab>("summary");
  const [forecast, setForecast] = useState<ForecastTab>("estimates");
  const [range, setRange] = useState("10Y");
  const [metric, setMetric] = useState<MetricId>(report.defaultMetric);
  const [fairText, setFairText] = useState<string | null>(null);
  const [normalText, setNormalText] = useState<string | null>(null);
  const [draft, setDraft] = useState<GrahamDraft>(emptyGrahamDraft);
  const [overlays, setOverlays] = useState<DrawnOverlay[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [customGrowth, setCustomGrowth] = useState("10");
  const [customMultiple, setCustomMultiple] = useState("15");
  const [customYears, setCustomYears] = useState("5");

  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem(grahamDraftKey(report.symbol));
      if (savedDraft) setDraft({ ...emptyGrahamDraft(), ...JSON.parse(savedDraft) });
      const savedOverlay = localStorage.getItem(`yearline:overlay:${report.symbol}`);
      if (savedOverlay) setOverlays(JSON.parse(savedOverlay));
    } catch {
      /* keep automatic values */
    }
    setHydrated(true);
  }, [report.symbol]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(grahamDraftKey(report.symbol), JSON.stringify(draft));
    localStorage.setItem(`yearline:overlay:${report.symbol}`, JSON.stringify(overlays));
  }, [draft, overlays, hydrated, report.symbol]);

  const anchor = report.months.at(-1)?.date ?? report.asOf ?? report.years.at(-1)?.fyEnd ?? null;
  const cut = anchor ? windowCutoff(anchor, range) : null;
  const months = report.months.filter((month) => !cut || month.date >= cut);
  const prepared = useMemo(() => {
    return report.years.map((row, index) => {
      const previous = index > 0 ? metricValue(report.years[index - 1], metric) : null;
      const shown = metricValue(row, metric);
      return { ...row, shown, yoy: yoyChange(shown, previous) };
    });
  }, [report.years, metric]);
  const years = prepared.filter((row) => row.estimate || !cut || row.fyEnd >= cut);
  const actuals = years.filter((row) => !row.estimate && row.shown != null && row.shown > 0);
  const growth = actuals.length >= 2 ? cagr(actuals[0].shown as number, actuals[actuals.length - 1].shown as number, yearFrac(actuals[0].fyEnd, actuals[actuals.length - 1].fyEnd)) : null;
  const fairAuto = fairValueMultiple(growth);
  const fairParsed = fairText == null ? null : Number(fairText);
  const fair = fairParsed != null && fairParsed > 0 ? fairParsed : fairAuto.multiple;
  const pes = years
    .filter((row) => !row.estimate && row.shown != null && row.shown > 0)
    .map((row) => {
      const price = priceAsOf(report.months, row.fyEnd);
      return price != null ? price / (row.shown as number) : null;
    })
    .filter((value): value is number => value != null && value > 0);
  const normalAuto = normalMultiple(pes);
  const normalParsed = normalText == null ? null : Number(normalText);
  const normal = normalParsed != null && normalParsed > 0 ? normalParsed : normalAuto;
  const blended = blendedValuation(report.years, report.price, report.asOf ?? anchor ?? new Date().toISOString().slice(0, 10), report.ttmEps);
  const graham = computeGraham(report, draft);
  const meta = metricMeta(metric);
  const firstEstimate = years.find((row) => row.estimate)?.fyEnd ?? null;

  const priceLine: ChartSeries = {
    id: "Price",
    color: "#1a1a1a",
    width: 1.8,
    points: months.map((month) => ({ date: month.date, value: month.close })),
  };

  function scaled(multiple: number, predicate: (row: (typeof years)[number]) => boolean = () => true): ChartPoint[] {
    return years.filter((row) => predicate(row) && row.shown != null).map((row) => ({ date: row.fyEnd, value: (row.shown as number) * multiple }));
  }

  const summarySeries: ChartSeries[] = [
    { id: "Fair value", color: "#e8872a", width: 2.4, dots: true, points: scaled(fair) },
    ...(normal != null ? [{ id: "Normal multiple", color: "#3c7dd9", width: 1.8, dash: "6 4", points: scaled(normal) } satisfies ChartSeries] : []),
    { id: "Dividends", color: "#c8960a", width: 1.6, dash: "1.5 4", points: years.map((row) => ({ date: row.fyEnd, value: row.dividend })) },
    priceLine,
    ...overlayLines(overlays, years),
  ];

  const lastActualEnd = [...years].reverse().find((row) => !row.estimate)?.fyEnd;
  const summaryAreas: ChartArea[] = [
    {
      id: "dividend-band",
      color: "rgba(214, 228, 168, 0.85)",
      upper: years.map((row) => ({ date: row.fyEnd, value: row.dividend ?? 0 })),
      lower: years.map((row) => ({ date: row.fyEnd, value: 0 })),
    },
    {
      id: "fair-actual",
      color: "rgba(27, 122, 78, 0.38)",
      upper: scaled(fair, (row) => !row.estimate),
      lower: bandFloor(years.filter((row) => !row.estimate)),
    },
    {
      id: "fair-estimate",
      color: "rgba(126, 196, 150, 0.55)",
      upper: scaled(fair, (row) => row.estimate || row.fyEnd === lastActualEnd),
      lower: bandFloor(years.filter((row) => row.estimate || row.fyEnd === lastActualEnd)),
    },
  ];

  const hlines = [
    graham.result.intrinsic != null ? { value: graham.result.intrinsic, color: "#6d28d9", label: "Intrinsic" } : null,
    graham.result.acceptable != null ? { value: graham.result.acceptable, color: "#0f766e", label: "Buy" } : null,
  ].filter((line): line is { value: number; color: string; label: string } => line != null);

  const changeClass = (report.change ?? 0) > 0 ? "up" : (report.change ?? 0) < 0 ? "down" : "";

  return (
    <main className="page">
      <header className="company">
        <p className="crumbs">{[report.type, report.country, report.sector, report.industry].filter(Boolean).join(" · ")}</p>
        <div className="company-row">
          <h1>{report.name} <span>{report.symbol}</span></h1>
          <p className={`price ${changeClass}`}>
            <strong>{formatPrice(report.price)}</strong>
            <span>{formatSignedPct(report.changePercent, 2)} {report.change != null ? `(${formatPrice(report.change)})` : ""}</span>
            <small>{report.asOf ? `At close ${report.asOf}` : "Price unavailable"}</small>
          </p>
        </div>
      </header>

      <GrahamPanel report={report} draft={draft} onChange={setDraft} />

      {report.warnings.length > 0 ? (
        <ul className="warnings">
          {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      ) : null}

      <div className="tabs" role="tablist">
        {(["summary", "performance", "forecast"] as Tab[]).map((item) => (
          <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "on" : ""} onClick={() => setTab(item)}>
            {item === "summary" ? "Summary" : item === "performance" ? "Performance" : "Forecasting"}
          </button>
        ))}
      </div>

      {tab === "forecast" ? (
        <div className="subtabs" role="tablist">
          {(
            [
              ["estimates", "Estimates"],
              ["normal", "Normal Multiple"],
              ["lt", "LT Growth"],
              ["cagr", "Historical CAGR"],
              ["custom", "Custom"],
            ] as [ForecastTab, string][]
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={forecast === id} className={forecast === id ? "on" : ""} onClick={() => setForecast(id)}>
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="toolbar">
        {tab !== "performance" && !(tab === "forecast" && forecast === "estimates") ? (
          <label className="metric">
            Price correlated with
            <select value={metric} onChange={(event) => { setMetric(event.target.value as MetricId); setFairText(null); setNormalText(null); }}>
              {METRICS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        ) : <span className="metric-note">{tab === "forecast" ? "Estimates use consensus EPS." : "Hypothetical $10,000 held over the selected range."}</span>}
        <div className="ranges" role="group" aria-label="Time range">
          {RANGES.map((item) => (
            <button key={item} type="button" aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>
          ))}
        </div>
      </div>

      <div className="workspace">
        <section className="card chart-card">
          {tab === "summary" ? (
            <ValuationChart
              series={summarySeries}
              areas={summaryAreas}
              hlines={hlines}
              axis={years.map((row) => ({ date: row.fyEnd, label: row.label }))}
              shadeFrom={firstEstimate}
              ariaLabel={`${report.symbol} price compared with ${meta.label}`}
            />
          ) : null}
          {tab === "forecast" ? (
            <ForecastChart
              report={report}
              years={years}
              months={months}
              forecast={forecast}
              fair={fair}
              normal={normal}
              growth={growth}
              metric={metric}
              firstEstimate={firstEstimate}
              customGrowth={Number(customGrowth)}
              customMultiple={Number(customMultiple)}
              customYears={Number(customYears)}
            />
          ) : null}
          {tab === "performance" ? <PerformanceChart report={report} months={months} cut={cut} /> : null}
          <ChartLegend tab={tab} forecast={forecast} />
          {tab !== "performance" ? (
            <YearTable
              years={years.map((row) => ({ key: row.fyEnd, label: row.label, estimate: row.estimate }))}
              rows={tableRows(years, metric, tab === "forecast" && forecast === "estimates", overlays)}
            />
          ) : null}
        </section>
        <aside className="side">
          {tab === "summary" ? (
            <SummarySide
              fair={fair}
              fairAuto={fairAuto}
              fairText={fairText}
              setFairText={setFairText}
              normal={normal}
              normalAuto={normalAuto}
              normalText={normalText}
              setNormalText={setNormalText}
              growth={growth}
              blended={blended}
              report={report}
              metricHint={meta.hint}
            />
          ) : null}
          {tab === "forecast" ? <ForecastSide report={report} blended={blended} forecast={forecast} growth={growth} historical={report} customGrowth={customGrowth} setCustomGrowth={setCustomGrowth} customMultiple={customMultiple} setCustomMultiple={setCustomMultiple} customYears={customYears} setCustomYears={setCustomYears} /> : null}
          {tab === "performance" ? <PerformanceSide report={report} months={months} /> : null}
        </aside>
      </div>

      {tab === "performance" ? <PerformanceTable report={report} months={months} /> : null}

      <OverlayImport
        onImport={(incoming) => {
          setOverlays((current) => [
            ...current,
            ...incoming.map((series, index) => ({
              ...series,
              enabled: true,
              color: OVERLAY_COLORS[(current.length + index) % OVERLAY_COLORS.length],
            })),
          ]);
        }}
      />
      {overlays.length > 0 ? (
        <ul className="overlay-list">
          {overlays.map((series, index) => (
            <li key={`${series.name}-${index}`}>
              <label>
                <input
                  type="checkbox"
                  checked={series.enabled}
                  onChange={() => setOverlays((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: !item.enabled } : item))}
                />
                <i style={{ background: series.color }} />
                {series.name}
              </label>
              <button type="button" onClick={() => setOverlays((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}

      <footer className="sources">
        <p>Prices: {report.sources.price}. Fundamentals: {report.sources.fundamentals}. Estimates: {report.sources.estimates}. AAA yield: {report.sources.yield}. Benchmark: {report.sources.benchmark}.</p>
        <p className="advice">Nothing here is financial advice. Figures can be revised by the company or the data feed, and a model is not a forecast of what the price will do.</p>
      </footer>
    </main>
  );
}

function bandFloor(rows: Array<YearRow & { shown: number | null }>): ChartPoint[] {
  return rows.filter((row) => row.shown != null).map((row) => ({ date: row.fyEnd, value: Math.max(0, row.dividend ?? 0) }));
}

function overlayLines(overlays: DrawnOverlay[], years: YearRow[]): ChartSeries[] {
  return overlays.filter((series) => series.enabled).map((series) => {
    const snapped = new Map<string, number>();
    for (const point of series.points) {
      const match = years.find((row) => row.fyEnd.slice(0, 4) === point.date.slice(0, 4));
      snapped.set(match?.fyEnd ?? point.date, point.value);
    }
    return {
      id: series.name,
      color: series.color,
      width: 1.7,
      dash: "4 3",
      points: [...snapped.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ date, value })),
    };
  });
}

function tableRows(
  years: Array<YearRow & { shown: number | null; yoy: number | null }>,
  metric: MetricId,
  estimates: boolean,
  overlays: DrawnOverlay[],
) {
  const rows: { label: string; tone?: string; values: string[] }[] = [
    { label: metricMeta(metric).label, values: years.map((row) => formatEps(row.shown, row.estimate)) },
    { label: "Chg / yr", values: years.map((row) => formatSignedPct(row.yoy, 1)) },
    { label: "Dividend", values: years.map((row) => formatEps(row.dividend, row.dividendEstimated)) },
  ];
  if (estimates) {
    rows.push(
      { label: "Analysts", values: years.map((row) => (row.analysts == null ? "—" : String(Math.round(row.analysts)))) },
      { label: "Low", values: years.map((row) => formatEps(row.low, row.estimate)) },
      { label: "High", values: years.map((row) => formatEps(row.high, row.estimate)) },
      { label: "7 days ago", values: years.map((row) => formatEps(row.eps7d, true)) },
      { label: "1 month ago", values: years.map((row) => formatEps(row.eps30d, true)) },
      { label: "3 months ago", values: years.map((row) => formatEps(row.eps90d, true)) },
      { label: "6 months ago", values: years.map(() => "—") },
    );
  }
  for (const series of overlays.filter((item) => item.enabled)) {
    rows.push({
      label: series.name,
      tone: series.color,
      values: years.map((row) => formatEps(overlayValueForYear(series, row.fyEnd))),
    });
  }
  return rows;
}

function SummarySide(props: {
  fair: number;
  fairAuto: { multiple: number; capped: boolean };
  fairText: string | null;
  setFairText: (value: string | null) => void;
  normal: number | null;
  normalAuto: number | null;
  normalText: string | null;
  setNormalText: (value: string | null) => void;
  growth: number | null;
  blended: ReturnType<typeof blendedValuation>;
  report: CompanyReport;
  metricHint: string;
}) {
  return (
    <>
      <section className="card key">
        <h2>Graph key</h2>
        <p className="muted">{props.metricHint}. The fair value multiple is this range's growth rate when growth is above 15% a year, and 15x otherwise.</p>
        <div className="key-stat"><i style={{ background: "#1f7a4e" }} /><span>Growth rate</span><strong>{formatPct(props.growth, 1)}</strong></div>
        <label className="key-edit">
          <i style={{ background: "#e8872a" }} />
          <span>Fair value multiple {props.fairAuto.capped && props.fairText == null ? "(capped)" : ""}</span>
          <input value={props.fairText ?? props.fair.toFixed(1)} onChange={(event) => props.setFairText(event.target.value)} />
        </label>
        <label className="key-edit">
          <i style={{ background: "#3c7dd9" }} />
          <span>Normal multiple</span>
          <input value={props.normalText ?? (props.normal == null ? "" : props.normal.toFixed(1))} onChange={(event) => props.setNormalText(event.target.value)} />
        </label>
        {(props.fairText != null || props.normalText != null) ? (
          <button type="button" className="text-button" onClick={() => { props.setFairText(null); props.setNormalText(null); }}>Use calculated multiples</button>
        ) : null}
      </section>
      <StatCard title="Valuation" rows={valuationRows(props.report, props.blended)} />
    </>
  );
}

function valuationRows(report: CompanyReport, blended: ReturnType<typeof blendedValuation>) {
  return [
    [blended?.kind === "ttm" ? "TTM P/E" : "Blended P/E", blended ? formatMultiple(blended.pe) : "—"],
    ["EPS yield", blended ? formatPct(blended.epsYield, 2) : "—"],
    ["Dividend yield", formatPct(report.dividendYield, 2)],
    ["Market cap", formatCompact(report.marketCap)],
    ["Enterprise value", formatCompact(report.enterpriseValue)],
    ["LT debt / capital", formatPct(report.ltDebtToCapital, 2)],
    ["Country", report.country ?? "—"],
    ["Industry", report.industry ?? "—"],
    ["Type", report.type ?? "—"],
  ] as [string, string][];
}

function ForecastSide(props: {
  report: CompanyReport;
  blended: ReturnType<typeof blendedValuation>;
  forecast: ForecastTab;
  growth: number | null;
  historical: CompanyReport;
  customGrowth: string;
  setCustomGrowth: (value: string) => void;
  customMultiple: string;
  setCustomMultiple: (value: string) => void;
  customYears: string;
  setCustomYears: (value: string) => void;
}) {
  return (
    <>
      {props.forecast === "custom" ? (
        <section className="card">
          <h2>Custom</h2>
          <label className="field">Growth %<input value={props.customGrowth} onChange={(event) => props.setCustomGrowth(event.target.value)} /></label>
          <label className="field">Multiple<input value={props.customMultiple} onChange={(event) => props.setCustomMultiple(event.target.value)} /></label>
          <label className="field">Years<input value={props.customYears} onChange={(event) => props.setCustomYears(event.target.value)} /></label>
        </section>
      ) : null}
      <StatCard
        title="Snapshot"
        rows={[
          ["Previous close", formatPrice(props.report.previousClose)],
          [props.blended?.kind === "ttm" ? "TTM P/E" : "Blended P/E", props.blended ? formatMultiple(props.blended.pe) : "—"],
          ["EPS yield", props.blended ? formatPct(props.blended.epsYield, 2) : "—"],
          ["Dividend yield", formatPct(props.report.dividendYield, 2)],
          ["Dividend increases", String(props.report.consecutiveIncreases)],
          ["Dividend payments", String(props.report.consecutivePayments)],
          ["Type", props.report.type ?? "—"],
        ]}
      />
      <StatCard
        title="Company"
        rows={[
          ["Industry", props.report.industry ?? "—"],
          ["Sector", props.report.sector ?? "—"],
          ["Country", props.report.country ?? "—"],
          ["Market cap", formatCompact(props.report.marketCap)],
          ["Enterprise value", formatCompact(props.report.enterpriseValue)],
          ["LT debt / capital", formatPct(props.report.ltDebtToCapital, 2)],
          ["Shares", props.report.shares ? formatCompact(props.report.shares).replace("$", "") : "—"],
        ]}
      />
      {props.forecast === "cagr" ? (
        <StatCard
          title="Historical EPS growth"
          rows={[
            ["3-year", formatPct(props.historical.historicalGrowth3y, 1)],
            ["5-year", formatPct(props.historical.historicalGrowth5y, 1)],
            ["10-year", formatPct(props.historical.historicalGrowth10y, 1)],
            ["This range", formatPct(props.growth, 1)],
          ]}
        />
      ) : null}
    </>
  );
}

function StatCard({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="card stats">
      <h2>{title}</h2>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ForecastChart(props: {
  report: CompanyReport;
  years: Array<YearRow & { shown: number | null }>;
  months: CompanyReport["months"];
  forecast: ForecastTab;
  fair: number;
  normal: number | null;
  growth: number | null;
  metric: MetricId;
  firstEstimate: string | null;
  customGrowth: number;
  customMultiple: number;
  customYears: number;
}) {
  const price: ChartSeries = {
    id: "Price",
    color: "#1a1a1a",
    width: 1.8,
    points: props.months.map((month) => ({ date: month.date, value: month.close })),
  };
  const axis = props.years.map((row) => ({ date: row.fyEnd, label: row.label }));
  if (props.forecast === "estimates") {
    const multiples = corridorMultiples(props.fair, props.normal);
    const consensus = props.years.filter((row) => row.gaapEps != null && (row.estimate || row.fyEnd === [...props.years].reverse().find((item) => !item.estimate)?.fyEnd));
    const series: ChartSeries[] = multiples.map((multiple, index) => ({
      id: `${multiple.toFixed(1)}x`,
      color: FAN_COLORS[index % FAN_COLORS.length],
      width: 1.6,
      endLabel: formatMultiple(multiple),
      points: consensus.map((row) => ({ date: row.fyEnd, value: (row.gaapEps as number) * multiple })),
    }));
    const bandYears = props.years.filter((row) => row.estimate && row.low != null && row.high != null && row.gaapEps != null);
    const areas: ChartArea[] = bandYears.length >= 2 ? [{
      id: "range",
      color: "rgba(46, 160, 90, 0.18)",
      upper: bandYears.map((row) => ({ date: row.fyEnd, value: (row.high as number) * props.fair })),
      lower: bandYears.map((row) => ({ date: row.fyEnd, value: (row.low as number) * props.fair })),
    }] : [];
    return <ValuationChart series={[...series, price]} areas={areas} axis={axis} shadeFrom={props.firstEstimate} ariaLabel={`${props.report.symbol} estimate corridor`} />;
  }

  if (props.forecast === "normal") {
    if (props.normal == null) return <p className="muted">Not enough positive years in this range to average a multiple.</p>;
    return (
      <ValuationChart
        series={[{
          id: "Normal multiple",
          color: "#3c7dd9",
          width: 2.2,
          endLabel: formatMultiple(props.normal),
          points: props.years.filter((row) => row.shown != null).map((row) => ({ date: row.fyEnd, value: (row.shown as number) * (props.normal as number) })),
        }, price]}
        axis={axis}
        shadeFrom={props.firstEstimate}
        ariaLabel={`${props.report.symbol} at its normal multiple`}
      />
    );
  }

  const base = [...props.years].reverse().find((row) => !row.estimate && row.shown != null && row.shown > 0);
  const rate = props.forecast === "custom"
    ? props.customGrowth / 100
    : props.forecast === "lt"
      ? (props.report.analystGrowth?.rate ?? props.growth ?? 0)
      : (props.report.historicalGrowth5y ?? props.report.historicalGrowth3y ?? props.growth ?? 0);
  const multiple = props.forecast === "custom" && props.customMultiple > 0 ? props.customMultiple : props.fair;
  const horizon = props.forecast === "custom" && props.customYears > 0 ? Math.min(15, Math.round(props.customYears)) : 5;
  if (!base?.shown) {
    return <p className="muted">Not enough history to project this series.</p>;
  }
  const projected: ChartPoint[] = [{ date: base.fyEnd, value: base.shown * multiple }];
  const labels = [{ date: base.fyEnd, label: base.label }];
  for (let year = 1; year <= horizon; year++) {
    const date = addYears(base.fyEnd, year);
    projected.push({ date, value: base.shown * (1 + rate) ** year * multiple });
    labels.push({ date, label: date.slice(2, 4) === date.slice(2, 4) ? `${date.slice(5, 7)}/${date.slice(2, 4)}` : date });
  }
  return (
    <ValuationChart
      series={[{ id: "Projected value", color: "#e8872a", width: 2.3, dots: true, endLabel: formatMultiple(multiple), points: projected }, price]}
      axis={labels}
      shadeFrom={addYears(base.fyEnd, 1)}
      ariaLabel={`${props.report.symbol} projected value`}
    />
  );
}

function PerformanceChart({ report, months, cut }: { report: CompanyReport; months: CompanyReport["months"]; cut: string | null }) {
  const stock = growthOf(months, report.dividends, 10000);
  const benchMonths = (report.benchmark?.months ?? []).filter((month) => !cut || month.date >= (months[0]?.date ?? cut));
  const bench = report.benchmark ? growthOf(benchMonths, report.benchmark.dividends, 10000) : null;
  if (!stock) return <p className="muted">Not enough price history in this range.</p>;
  return (
    <>
      <ValuationChart
        series={[
          { id: "With dividends", color: "#1a1a1a", width: 2.2, points: stock.path.map((point) => ({ date: point.date, value: point.value })) },
          { id: "Price only", color: "#8b97a3", width: 1.5, dash: "5 4", points: stock.pricePath.map((point) => ({ date: point.date, value: point.value })) },
          ...(bench ? [{ id: "S&P 500", color: "#3c7dd9", width: 2, points: bench.path.map((point) => ({ date: point.date, value: point.value })) } satisfies ChartSeries] : []),
        ]}
        yFormat={(value) => `$${Math.round(value).toLocaleString("en-US")}`}
        ariaLabel={`Growth of $10,000 in ${report.symbol}`}
      />
      <div className="perf-grid">
        <PerfCard title={report.symbol} path={stock} />
        {bench ? <PerfCard title="S&P 500 (SPY)" path={bench} /> : <p className="muted">The S&P 500 comparison did not load.</p>}
      </div>
    </>
  );
}

function PerfCard({ title, path }: { title: string; path: NonNullable<ReturnType<typeof growthOf>> }) {
  return (
    <article className="perf-card">
      <h3>{title}</h3>
      <p className="perf-value">{`$${Math.round(path.endingValue).toLocaleString("en-US")}`}</p>
      <dl>
        <div><dt>Capital appreciation</dt><dd>{formatSignedPct(path.capitalReturn, 1)}</dd></div>
        <div><dt>Dividends collected</dt><dd>{formatPrice(path.dividendsCollected)}</dd></div>
        <div><dt>Total return</dt><dd>{formatSignedPct(path.totalReturn, 1)}</dd></div>
        <div><dt>Annualized, cash dividends</dt><dd>{formatSignedPct(path.annualized, 1)}</dd></div>
        <div><dt>Annualized, reinvested</dt><dd>{formatSignedPct(path.reinvestedAnnualized, 1)}</dd></div>
      </dl>
    </article>
  );
}

function PerformanceSide({ report, months }: { report: CompanyReport; months: CompanyReport["months"] }) {
  const stock = growthOf(months, report.dividends, 10000);
  const bench = report.benchmark ? growthOf(report.benchmark.months.filter((month) => month.date >= (months[0]?.date ?? month.date) && month.date <= (months.at(-1)?.date ?? month.date)), report.benchmark.dividends, 10000) : null;
  const edge = stock?.annualized != null && bench?.annualized != null ? stock.annualized - bench.annualized : null;
  return (
    <StatCard
      title="Versus the S&P 500"
      rows={[
        ["Window", stock ? `${stock.startDate} to ${stock.endDate}` : "—"],
        ["Annualized edge", formatSignedPct(edge, 1)],
        ["Start price", formatPrice(stock?.startPrice)],
        ["End price", formatPrice(stock?.endPrice)],
      ]}
    />
  );
}

function PerformanceTable({ report, months }: { report: CompanyReport; months: CompanyReport["months"] }) {
  const byYear = new Map<string, { date: string; close: number }>();
  for (const month of months) {
    const year = month.date.slice(0, 4);
    const prev = byYear.get(year);
    if (!prev || month.date > prev.date) byYear.set(year, month);
  }
  const rows = [...byYear.values()];
  return (
    <section className="card">
      <h2>Year-end closes in this range</h2>
      <div className="table-scroll">
        <table className="plain-table">
          <thead><tr><th>Year</th><th>Price</th><th>Dividends in year</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const year = row.date.slice(0, 4);
              const dividends = report.dividends.filter((div) => div.date.slice(0, 4) === year).reduce((sum, div) => sum + div.amount, 0);
              return (
                <tr key={year}>
                  <td>{year}</td>
                  <td>{formatPrice(row.close)}</td>
                  <td>{dividends > 0 ? formatPrice(dividends) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ChartLegend({ tab, forecast }: { tab: Tab; forecast: ForecastTab }) {
  if (tab === "performance") {
    return <p className="legend">Black is $10,000 with dividends kept as cash. Gray is price only. Blue is the same cash-dividend path for SPY, a stand-in for the S&P 500.</p>;
  }
  if (tab === "forecast" && forecast === "estimates") {
    return <p className="legend">Each colored line is consensus EPS times a multiple, from the fair value multiple down toward 15x. The tint is the high-to-low estimate range at the fair value multiple. Black is the monthly price. Revision history in the table is 7 days, 1 month, and 3 months. This feed has no 6-month-ago figure.</p>;
  }
  if (tab === "forecast") {
    return <p className="legend">Orange is the projected per-share figure times the multiple. Black is the monthly price. The shaded area is the projection.</p>;
  }
  return <p className="legend">Green is earnings times the fair value multiple, lighter where the year is an estimate. Orange is that fair value line. Blue is the historical average multiple. Yellow is dividends. Black is the monthly price. Purple and teal horizontals are the Graham intrinsic value and acceptable buy price.</p>;
}
