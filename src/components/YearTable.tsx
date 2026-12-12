export function YearTable({
  years,
  rows,
}: {
  years: { key: string; label: string; estimate: boolean }[];
  rows: { label: string; tone?: string; values: (string | null)[] }[];
}) {
  if (years.length === 0) return <p className="muted">No fiscal years in this range.</p>;
  return (
    <div className="table-scroll">
      <table className="year-table">
        <thead>
          <tr>
            <th>FY</th>
            {years.map((year) => (
              <th key={year.key} className={year.estimate ? "est" : undefined}>
                {year.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th style={row.tone ? { color: row.tone } : undefined}>{row.label}</th>
              {row.values.map((value, index) => (
                <td key={years[index]?.key ?? index} className={years[index]?.estimate ? "est" : undefined}>
                  {value ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
