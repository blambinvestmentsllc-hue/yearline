import Link from "next/link";

const EXAMPLES = ["NVDA", "AAPL", "KO", "MSFT", "JNJ"];

export default function HomePage() {
  return (
    <main className="home">
      <h1>Yearline</h1>
      <p className="lede">Price, earnings, and a Graham value for a ticker you type in.</p>
      <p>Summary puts the monthly price on the earnings line. Forecasting lays out analyst estimates. Performance shows what a past holding would have returned next to the S&P 500.</p>
      <div className="chips">
        {EXAMPLES.map((symbol) => (
          <Link key={symbol} href={`/${symbol}`}>{symbol}</Link>
        ))}
      </div>
      <div className="home-grid">
        <article>
          <h2>Summary</h2>
          <p>Fair value and the historical average multiple, dividends, and the price, with forward years shaded.</p>
        </article>
        <article>
          <h2>Forecasting</h2>
          <p>Consensus EPS across a corridor of multiples, or your own growth rate and multiple.</p>
        </article>
        <article>
          <h2>Graham</h2>
          <p>The workbook formula, filled from trailing EPS, a growth estimate, and the AAA corporate yield. Every input can be overridden.</p>
        </article>
      </div>
      <p className="advice">Nothing here is financial advice.</p>
    </main>
  );
}
