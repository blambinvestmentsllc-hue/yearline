import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { TickerWorkspace } from "@/components/TickerWorkspace";
import { clientKey, getCompany, RateLimitError } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }): Promise<Metadata> {
  const { symbol } = await params;
  return { title: symbol.toUpperCase() };
}

export default async function SymbolPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const clean = symbol.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(clean)) notFound();
  if (symbol !== clean) redirect(`/${clean}`);
  let report;
  try {
    report = await getCompany(clean, clientKey(await headers()));
  } catch (error) {
    if (error instanceof RateLimitError) {
      return (
        <main className="missing">
          <h1>Slow down</h1>
          <p>Too many lookups. Try again in about {error.retryAfter} seconds.</p>
        </main>
      );
    }
    throw error;
  }
  if (!report) {
    return (
      <main className="missing">
        <h1>No data for {clean}</h1>
        <p>Yearline could not find a price or SEC filing for that ticker.</p>
      </main>
    );
  }
  return <TickerWorkspace report={report} />;
}
