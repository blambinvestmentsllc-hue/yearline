export function formatPrice(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const body =
    abs >= 10000
      ? formatCompact(abs).replace("$", "")
      : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "-" : ""}$${body}`;
}

export function formatCompact(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const units: [string, number][] = [
    ["T", 1e12],
    ["B", 1e9],
    ["M", 1e6],
  ];
  for (const [unit, size] of units) {
    if (abs >= size) return `${sign}$${(abs / size).toFixed(digits)}${unit}`;
  }
  return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export function formatPct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const scaled = n * 100;
  const text = `${scaled.toFixed(digits)}%`;
  return scaled > 0 ? text : text;
}

export function formatSignedPct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const text = formatPct(Math.abs(n), digits);
  if (n > 0) return `+${text}`;
  if (n < 0) return `-${text}`;
  return text;
}

export function formatMultiple(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const digits = Math.abs(n) >= 100 ? 0 : 1;
  return `${n.toFixed(digits)}x`;
}

export function formatEps(n: number | null | undefined, estimate = false): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const text = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return estimate ? `${text}E` : text;
}

export function formatNumber(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
