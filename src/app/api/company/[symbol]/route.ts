import { NextResponse } from "next/server";
import { clientKey, getCompany, RateLimitError } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await context.params;
  if (!/^[A-Za-z][A-Za-z0-9.\-]{0,9}$/.test(symbol)) {
    return NextResponse.json({ error: "Enter a ticker such as NVDA." }, { status: 400 });
  }
  try {
    const report = await getCompany(symbol, clientKey(request.headers));
    if (!report) return NextResponse.json({ error: `No data for ${symbol.toUpperCase()}.` }, { status: 404 });
    return NextResponse.json(report, { headers: { "cache-control": "private, max-age=120" } });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        { status: 429, headers: { "retry-after": String(error.retryAfter) } },
      );
    }
    const message = error instanceof Error ? error.message : "The data request failed.";
    return NextResponse.json({ error: message.slice(0, 240) }, { status: 502 });
  }
}
