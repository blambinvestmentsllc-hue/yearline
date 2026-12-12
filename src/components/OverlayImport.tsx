"use client";

import { useState } from "react";
import { seriesFromMatrix, type Cell, type OverlaySeries } from "@/lib/overlay";

export function OverlayImport({ onImport }: { onImport: (series: OverlaySeries[]) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function onFile(file: File | null) {
    setError(null);
    setNote(null);
    if (!file) return;
    if (file.size > 2_000_000) {
      setError("Use a file under 2 MB.");
      return;
    }
    const name = file.name.toLowerCase();
    try {
      const matrix = name.endsWith(".csv") || file.type.includes("csv") ? parseCsv(await file.text()) : await parseWorkbook(await file.arrayBuffer());
      const series = seriesFromMatrix(matrix);
      if (series.length === 0) {
        setError("No year or date columns with numbers were found. Use a header row of years, or a date column plus value columns.");
        return;
      }
      onImport(series);
      setNote(`Added ${series.length} series from ${file.name}. They stay in this browser.`);
    } catch {
      setError("That file could not be read.");
    }
  }

  return (
    <section className="card overlay">
      <div>
        <h2>Your data overlay</h2>
        <p>Import a CSV or Excel file to draw extra lines on the summary chart and extra rows in the table. Nothing is uploaded.</p>
      </div>
      <label className="file">
        Choose file
        <input
          type="file"
          accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => {
            void onFile(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      {note ? <p className="muted">{note}</p> : null}
    </section>
  );
}

function parseCsv(text: string): Cell[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

async function parseWorkbook(buffer: ArrayBuffer): Promise<Cell[][]> {
  const XLSX = await import("xlsx");
  const book = XLSX.read(buffer, { type: "array", cellDates: true, cellFormula: false, sheetRows: 300 });
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<(string | number | Date | null)[]>(sheet, { header: 1, raw: true, defval: null });
  return rows.map((row) =>
    row.map((cell) => {
      if (cell instanceof Date) return cell.toISOString().slice(0, 10);
      if (typeof cell === "number" || typeof cell === "string" || cell == null) return cell;
      return String(cell);
    }),
  );
}
