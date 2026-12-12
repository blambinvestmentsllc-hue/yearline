"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatPrice } from "@/lib/format";

export type ChartPoint = { date: string; value: number | null };

export type ChartSeries = {
  id: string;
  color: string;
  width?: number;
  dash?: string;
  points: ChartPoint[];
  dots?: boolean;
  endLabel?: string;
};

export type ChartArea = {
  id: string;
  color: string;
  upper: ChartPoint[];
  lower: ChartPoint[];
};

export type ChartHLine = { value: number; color: string; label: string };

type Props = {
  series: ChartSeries[];
  areas?: ChartArea[];
  hlines?: ChartHLine[];
  axis?: { date: string; label: string }[];
  shadeFrom?: string | null;
  yFormat?: (value: number) => string;
  ariaLabel: string;
};

const PAD = { l: 64, r: 78, t: 16, b: 36 };

export function ValuationChart({ series, areas = [], hlines = [], axis = [], shadeFrom, yFormat = formatPrice, ariaLabel }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  const [hover, setHover] = useState<{ x: number; date: string } | null>(null);
  const clipId = useId().replace(/:/g, "");

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(320, Math.floor(node.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const height = width < 720 ? 380 : 490;
  const model = useMemo(() => layout({ width, height, series, areas, hlines, axis, shadeFrom }), [width, height, series, areas, hlines, axis, shadeFrom]);

  function onMove(event: React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width;
    if (!model || x < PAD.l || x > width - PAD.r) {
      setHover(null);
      return;
    }
    const date = model.dateAt(x);
    setHover(date ? { x, date } : null);
  }

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        className="chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD.l} y={PAD.t} width={Math.max(0, width - PAD.l - PAD.r)} height={Math.max(0, height - PAD.t - PAD.b)} />
          </clipPath>
        </defs>
        {model?.grid.map((tick) => (
          <g key={tick.value}>
            <line x1={PAD.l} x2={width - PAD.r} y1={tick.y} y2={tick.y} className="grid-line" />
            <text x={PAD.l - 8} y={tick.y + 4} className="axis-label" textAnchor="end">
              {yFormat(tick.value)}
            </text>
          </g>
        ))}
        {model?.shade ? <rect x={model.shade.x} y={PAD.t} width={model.shade.w} height={height - PAD.t - PAD.b} className="estimate-shade" /> : null}
        <g clipPath={`url(#${clipId})`}>
          {model?.areaPaths.map((area) => (
            <path key={area.id} d={area.d} fill={area.color} />
          ))}
          {model?.linePaths.map((line) => (
            <path key={line.id} d={line.d} fill="none" stroke={line.color} strokeWidth={line.width} strokeDasharray={line.dash} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {model?.dots.map((dot) => (
            <circle key={dot.id} cx={dot.x} cy={dot.y} r={3.4} fill="#fff" stroke={dot.color} strokeWidth={1.6} />
          ))}
        </g>
        {model?.hlines.map((line) => (
          <g key={line.label}>
            <line x1={PAD.l} x2={width - PAD.r} y1={line.y} y2={line.y} stroke={line.color} strokeDasharray="5 4" strokeWidth={1.4} />
            <text x={width - PAD.r + 6} y={line.y + 4} fill={line.color} className="end-label">
              {line.label}
            </text>
          </g>
        ))}
        {model?.endLabels.map((label) => (
          <text key={label.id} x={width - PAD.r + 6} y={label.y} fill={label.color} className="end-label">
            {label.text}
          </text>
        ))}
        {model?.xLabels.map((label) => (
          <text key={label.date} x={label.x} y={height - 12} className="axis-label" textAnchor="middle">
            {label.label}
          </text>
        ))}
        {hover && model ? (
          <line x1={hover.x} x2={hover.x} y1={PAD.t} y2={height - PAD.b} className="hover-line" />
        ) : null}
      </svg>
      {hover && model ? (
        <div className="chart-tip" style={{ left: Math.min(hover.x + 12, width - 180) }}>
          <strong>{hover.date}</strong>
          {model.tipRows(hover.date).map((row) => (
            <div key={row.id}>
              <i style={{ background: row.color }} />
              <span>{row.name}</span>
              <b>{row.value == null ? "—" : yFormat(row.value)}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function layout(input: {
  width: number;
  height: number;
  series: ChartSeries[];
  areas: ChartArea[];
  hlines: ChartHLine[];
  axis: { date: string; label: string }[];
  shadeFrom?: string | null;
}) {
  const dates: string[] = [];
  const values: number[] = [];
  const collect = (points: ChartPoint[]) => {
    for (const point of points) {
      dates.push(point.date);
      if (point.value != null && Number.isFinite(point.value)) values.push(point.value);
    }
  };
  input.series.forEach((series) => collect(series.points));
  input.areas.forEach((area) => {
    collect(area.upper);
    collect(area.lower);
  });
  input.axis.forEach((tick) => dates.push(tick.date));
  for (const line of input.hlines) if (Number.isFinite(line.value)) values.push(line.value);
  if (dates.length === 0 || values.length === 0) return null;

  const times = dates.map(ms);
  let x0 = Math.min(...times);
  let x1 = Math.max(...times);
  if (x0 === x1) {
    x0 -= 86400000;
    x1 += 86400000;
  }
  let y0 = Math.min(0, ...values);
  let y1 = Math.max(...values);
  if (y1 === y0) y1 = y0 + 1;
  const pad = (y1 - y0) * 0.08;
  y1 += pad;
  if (y0 < 0) y0 -= pad;
  const innerW = Math.max(1, input.width - PAD.l - PAD.r);
  const innerH = Math.max(1, input.height - PAD.t - PAD.b);
  const xOf = (date: string) => PAD.l + ((ms(date) - x0) / (x1 - x0)) * innerW;
  const yOf = (value: number) => PAD.t + (1 - (value - y0) / (y1 - y0)) * innerH;

  const grid = niceTicks(y0, y1, 5).map((value) => ({ value, y: yOf(value) }));
  const areaPaths = input.areas.flatMap((area) => polygon(area, xOf, yOf));
  const linePaths = input.series.flatMap((series) =>
    runs(series.points).map((run, index) => ({
      id: `${series.id}-${index}`,
      d: linePath(run, xOf, yOf),
      color: series.color,
      width: series.width ?? 2,
      dash: series.dash,
    })),
  );
  const dots = input.series.flatMap((series) =>
    series.dots
      ? series.points
          .filter((point) => point.value != null)
          .map((point) => ({ id: `${series.id}-${point.date}`, x: xOf(point.date), y: yOf(point.value as number), color: series.color }))
      : [],
  );
  const rawLabels = input.series
    .filter((series) => series.endLabel)
    .map((series) => {
      const last = [...series.points].reverse().find((point) => point.value != null);
      if (!last?.value) return null;
      return { id: series.id, text: series.endLabel as string, y: yOf(last.value) + 4, color: series.color };
    })
    .filter((label): label is { id: string; text: string; y: number; color: string } => label != null);
  const endLabels = separate(rawLabels);
  const hlineMarks = input.hlines
    .filter((line) => Number.isFinite(line.value))
    .map((line) => ({ ...line, y: yOf(line.value) }));
  const xLabels = pickAxis(input.axis, xOf, innerW);
  const shade = input.shadeFrom ? { x: Math.max(PAD.l, xOf(input.shadeFrom)), w: Math.max(0, input.width - PAD.r - Math.max(PAD.l, xOf(input.shadeFrom))) } : null;

  const tipRows = (date: string) => {
    const target = ms(date);
    return input.series.map((series) => {
      let best: ChartPoint | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const point of series.points) {
        const dist = Math.abs(ms(point.date) - target);
        if (dist < bestDist) {
          bestDist = dist;
          best = point;
        }
      }
      const near = best && bestDist < 1000 * 60 * 60 * 24 * 40;
      return { id: series.id, name: series.endLabel || series.id, color: series.color, value: near ? best?.value ?? null : null };
    });
  };

  const dateAt = (x: number) => {
    const time = x0 + ((x - PAD.l) / innerW) * (x1 - x0);
    let best = dates[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const date of dates) {
      const dist = Math.abs(ms(date) - time);
      if (dist < bestDist) {
        bestDist = dist;
        best = date;
      }
    }
    return best;
  };

  return { grid, areaPaths, linePaths, dots, endLabels, hlines: hlineMarks, xLabels, shade, tipRows, dateAt };
}

function polygon(area: ChartArea, xOf: (date: string) => number, yOf: (value: number) => number) {
  const lowerByDate = new Map(area.lower.map((point) => [point.date, point.value]));
  const paths: { id: string; d: string; color: string }[] = [];
  let upper: { date: string; value: number }[] = [];
  let lower: number[] = [];
  const flush = () => {
    if (upper.length < 2) return;
    const forward = upper.map((point) => `${xOf(point.date).toFixed(1)},${yOf(point.value).toFixed(1)}`);
    const back = upper.map((point, index) => `${xOf(point.date).toFixed(1)},${yOf(lower[index]).toFixed(1)}`).reverse();
    paths.push({ id: `${area.id}-${paths.length}`, d: `M${forward.join(" L")} L${back.join(" L")} Z`, color: area.color });
  };
  for (const point of area.upper) {
    const floor = lowerByDate.get(point.date);
    if (point.value == null || floor == null || !Number.isFinite(point.value) || !Number.isFinite(floor)) {
      flush();
      upper = [];
      lower = [];
      continue;
    }
    upper.push({ date: point.date, value: point.value });
    lower.push(Math.min(floor, point.value));
  }
  flush();
  return paths;
}

function linePath(points: { date: string; value: number }[], xOf: (date: string) => number, yOf: (value: number) => number) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${xOf(point.date).toFixed(1)},${yOf(point.value).toFixed(1)}`).join(" ");
}

function runs(points: ChartPoint[]) {
  const out: { date: string; value: number }[][] = [];
  let current: { date: string; value: number }[] = [];
  for (const point of points) {
    if (point.value == null || !Number.isFinite(point.value)) {
      if (current.length) out.push(current);
      current = [];
      continue;
    }
    current.push({ date: point.date, value: point.value });
  }
  if (current.length) out.push(current);
  return out;
}

function pickAxis(axis: { date: string; label: string }[], xOf: (date: string) => number, innerW: number) {
  const sorted = [...axis].sort((a, b) => a.date.localeCompare(b.date));
  const minGap = 48;
  const kept: { date: string; label: string; x: number }[] = [];
  for (const tick of sorted) {
    const x = xOf(tick.date);
    if (kept.length === 0 || x - kept[kept.length - 1].x >= minGap) kept.push({ ...tick, x });
  }
  if (kept.length > Math.floor(innerW / minGap)) return kept.slice(-Math.floor(innerW / minGap));
  return kept;
}

function separate(labels: { id: string; text: string; y: number; color: string }[]) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < 13) sorted[i].y = sorted[i - 1].y + 13;
  }
  return sorted;
}

function niceTicks(min: number, max: number, count: number) {
  const span = max - min;
  const step = niceStep(span / Math.max(1, count));
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= max + step * 0.01; value += step) ticks.push(value);
  return ticks;
}

function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const err = raw / pow;
  const nice = err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  return nice * pow;
}

function ms(iso: string) {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
}
