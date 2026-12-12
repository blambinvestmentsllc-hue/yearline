import { parseLooseDate } from "./finance";

export type OverlayPoint = { date: string; value: number };
export type OverlaySeries = { name: string; points: OverlayPoint[] };

export type Cell = string | number | null;

/**
 * Read a generic spreadsheet grid.
 * Wide layout: a header row of years or dates, and one series per following row.
 * Long layout: a date column plus one or more numeric columns.
 */
export function seriesFromMatrix(matrix: Cell[][]): OverlaySeries[] {
  const rows = matrix
    .map((row) => row.map((cell) => normalizeCell(cell)))
    .filter((row) => row.some((cell) => cell !== ""));
  if (rows.length < 2) return [];

  const wide = parseWide(rows);
  if (wide.length > 0) return wide;
  return parseLong(rows);
}

function normalizeCell(cell: Cell): string {
  if (cell == null) return "";
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) return "";
    return String(cell);
  }
  return cell.trim();
}

function parseWide(rows: string[][]): OverlaySeries[] {
  let headerIndex = -1;
  let headerScore = 1;
  rows.forEach((row, index) => {
    const score = row.filter((cell) => parseLooseDate(cell)).length;
    if (score > headerScore) {
      headerScore = score;
      headerIndex = index;
    }
  });
  if (headerIndex < 0) return [];
  const headers = rows[headerIndex].map((cell) => parseLooseDate(cell));
  const series: OverlaySeries[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const nameCell = row.find((cell, index) => headers[index] == null && cell !== "" && Number.isNaN(Number(cell)));
    const name = nameCell && Number.isNaN(Number(nameCell)) ? nameCell : "";
    const points: OverlayPoint[] = [];
    headers.forEach((date, index) => {
      if (!date) return;
      const value = Number(row[index]);
      if (Number.isFinite(value)) points.push({ date, value });
    });
    if (points.length === 0) continue;
    series.push({ name: name || `Series ${series.length + 1}`, points });
  }
  return series;
}

function parseLong(rows: string[][]): OverlaySeries[] {
  const header = rows[0].map((cell) => cell.toLowerCase());
  let dateCol = header.findIndex((cell) => /date|year|fiscal|fy\b|period/.test(cell));
  if (dateCol < 0) {
    const scores = rows[0].map((_, index) =>
      rows.slice(1).filter((row) => parseLooseDate(row[index] ?? "")).length,
    );
    const best = scores.reduce((top, score, index) => (score > top.score ? { score, index } : top), { score: 0, index: -1 });
    if (best.score >= 2) dateCol = best.index;
  }
  if (dateCol < 0) return [];
  const valueCols = rows[0]
    .map((cell, index) => ({ cell, index }))
    .filter(({ index }) => index !== dateCol);
  if (valueCols.length === 0) return [];
  const startRow = header.some((cell) => /date|year|fiscal|eps|value|series/.test(cell)) ? 1 : 1;
  return valueCols
    .map(({ cell, index }) => {
      const points: OverlayPoint[] = [];
      for (const row of rows.slice(startRow)) {
        const date = parseLooseDate(row[dateCol] ?? "");
        const value = Number(row[index]);
        if (date && Number.isFinite(value)) points.push({ date, value });
      }
      const name = cell && Number.isNaN(Number(cell)) ? cell : `Series ${index + 1}`;
      return { name, points };
    })
    .filter((series) => series.points.length > 0);
}

export function overlayValueForYear(series: OverlaySeries, fyEnd: string): number | null {
  const year = fyEnd.slice(0, 4);
  const sameYear = series.points.filter((point) => point.date.slice(0, 4) === year);
  const pool = sameYear.length > 0 ? sameYear : series.points;
  let best: OverlayPoint | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  const target = Date.parse(`${fyEnd}T00:00:00Z`);
  for (const point of pool) {
    const dist = Math.abs(Date.parse(`${point.date}T00:00:00Z`) - target);
    if (dist < bestDist) {
      bestDist = dist;
      best = point;
    }
  }
  if (!best) return null;
  if (sameYear.length === 0 && bestDist > 1000 * 60 * 60 * 24 * 45) return null;
  return best.value;
}
