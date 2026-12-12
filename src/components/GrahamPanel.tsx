"use client";

import { evaluateGraham, BASELINE_AAA, GROWTH_WEIGHT, NO_GROWTH_PE, type GrahamResult } from "@/lib/graham";
import { formatPct, formatPrice } from "@/lib/format";
import type { CompanyReport } from "@/lib/types";

export type GrahamDraft = {
  eps: number | null;
  growth: number | null;
  y: number | null;
  margin: number;
};

export function grahamDraftKey(symbol: string) {
  return `yearline:graham:${symbol}`;
}

export function emptyGrahamDraft(): GrahamDraft {
  return { eps: null, growth: null, y: null, margin: 0.15 };
}

export function computeGraham(report: CompanyReport, draft: GrahamDraft): { result: GrahamResult; eps: number | null; growth: number | null; y: number | null; growthLabel: string; yLabel: string } {
  const autoGrowth = report.analystGrowth;
  const eps = draft.eps ?? roundTo(report.ttmEps, 4);
  const growth = draft.growth ?? (autoGrowth ? roundTo(autoGrowth.rate * 100, 2) : null);
  const y = draft.y ?? roundTo(report.aaa?.value ?? null, 2);
  const growthLabel = draft.growth != null ? "Entered manually" : autoGrowth?.label ?? "Not available";
  const yLabel = draft.y != null
    ? "Entered manually"
    : report.aaa
      ? `${report.aaa.label}, ${report.aaa.date}`
      : "Not available";
  const result = evaluateGraham({
    eps,
    growthPercent: growth,
    yieldPercent: y,
    margin: draft.margin,
    price: report.price,
  });
  return { result, eps, growth, y, growthLabel, yLabel };
}

function roundTo(value: number | null, digits: number): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function GrahamPanel({
  report,
  draft,
  onChange,
}: {
  report: CompanyReport;
  draft: GrahamDraft;
  onChange: (next: GrahamDraft) => void;
}) {
  const model = computeGraham(report, draft);
  const { result } = model;
  const signalText = result.signal === "buy" ? "Buy" : result.signal === "sell" ? "Sell" : "—";
  const between = result.signal === "sell" && result.priceToIntrinsic != null && result.priceToIntrinsic < 1;

  return (
    <section className="graham" aria-label="Graham revised valuation">
      <div className={`signal ${result.signal ?? "empty"}`}>
        <span>Workbook signal</span>
        <strong>{signalText}</strong>
        <p>
          {result.signal === "buy" && "Price is at or below the acceptable buy price."}
          {result.signal === "sell" && "Price is above the acceptable buy price."}
          {result.signal == null && (result.reason ?? "Waiting on inputs.")}
          {between && " It is still below intrinsic value."}
        </p>
      </div>
      <dl className="graham-results">
        <div>
          <dt>Intrinsic value</dt>
          <dd>{formatPrice(result.intrinsic)}</dd>
        </div>
        <div>
          <dt>Acceptable buy</dt>
          <dd>{formatPrice(result.acceptable)}</dd>
        </div>
        <div>
          <dt>Current price</dt>
          <dd>{formatPrice(report.price)}</dd>
        </div>
        <div>
          <dt>Price − intrinsic value</dt>
          <dd>{formatPrice(result.dollarGap)}</dd>
        </div>
        <div>
          <dt>Price ÷ intrinsic value</dt>
          <dd>{result.priceToIntrinsic == null ? "—" : formatPct(result.priceToIntrinsic, 1)}</dd>
        </div>
      </dl>
      <div className="graham-inputs">
        <Field
          label="EPS TTM"
          auto={draft.eps == null}
          autoText={report.ttmEpsSource ?? "No automatic EPS"}
          value={model.eps}
          onChange={(eps) => onChange({ ...draft, eps })}
        />
        <Field
          label="Growth g, percent"
          auto={draft.growth == null}
          autoText={model.growthLabel}
          value={model.growth}
          onChange={(growth) => onChange({ ...draft, growth })}
        />
        <Field
          label="AAA yield Y, percent"
          auto={draft.y == null}
          autoText={model.yLabel}
          value={model.y}
          onChange={(y) => onChange({ ...draft, y })}
        />
        <label className="field">
          <span>Margin of safety</span>
          <input
            type="number"
            min={0}
            max={90}
            step={1}
            value={Math.round(draft.margin * 1000) / 10}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (!Number.isFinite(next)) return;
              onChange({ ...draft, margin: Math.min(0.9, Math.max(0, next / 100)) });
            }}
          />
          <small>Percent below intrinsic value. The sheet's factor is {Math.round(result.factor * 100)}%.</small>
        </label>
      </div>
      <div className="graham-foot">
        <p className="formula">
          V = EPS × ({NO_GROWTH_PE} + {GROWTH_WEIGHT} × g) × {BASELINE_AAA} / Y
          {result.intrinsic != null && model.eps != null && model.growth != null && model.y != null
            ? ` = ${model.eps.toFixed(2)} × (${NO_GROWTH_PE} + ${model.growth.toFixed(1)}) × ${BASELINE_AAA} / ${model.y.toFixed(2)} = ${formatPrice(result.intrinsic)}`
            : ""}
        </p>
        <p>
          g is a percent, so 10 means 10%. The 7, the 1× weight on g, and the 4.4 baseline are fixed, as in the workbook.
          Acceptable buy price = intrinsic value × {Math.round(result.factor * 100)}%.
        </p>
        {report.historicalGrowth3y != null && report.analystGrowth?.kind !== "historical-3y" ? (
          <p>
            3-year historical EPS growth is {formatPct(report.historicalGrowth3y, 1)}.{" "}
            <button type="button" className="text-button" onClick={() => onChange({ ...draft, growth: report.historicalGrowth3y! * 100 })}>
              Use that rate
            </button>
          </p>
        ) : null}
        {report.aaaAlt ? (
          <p>
            {report.aaaAlt.label}: {report.aaaAlt.value.toFixed(2)}% on {report.aaaAlt.date}.{" "}
            <button type="button" className="text-button" onClick={() => onChange({ ...draft, y: report.aaaAlt!.value })}>
              Use this yield
            </button>
          </p>
        ) : null}
        <p className="advice">Nothing here is financial advice.</p>
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  auto,
  autoText,
  onChange,
}: {
  label: string;
  value: number | null;
  auto: boolean;
  autoText: string;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className="field">
      <span>
        {label}
        <em>{auto ? "Auto" : "Edited"}</em>
      </span>
      <input
        type="number"
        step="0.01"
        value={value ?? ""}
        onChange={(event) => {
          if (event.target.value === "") {
            onChange(null);
            return;
          }
          const next = Number(event.target.value);
          onChange(Number.isFinite(next) ? next : null);
        }}
      />
      <small>
        {autoText}
        {auto ? null : (
          <>
            {" "}
            <button type="button" className="text-button" onClick={() => onChange(null)}>
              Reset
            </button>
          </>
        )}
      </small>
    </label>
  );
}
