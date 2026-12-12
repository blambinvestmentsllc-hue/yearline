# Yearline

Personal research charts for a stock ticker: price against earnings, analyst estimates, a past holding compared with the S&P 500, and Graham's revised valuation from the owner's workbook.

Nothing here is financial advice.

## Data

Prices, dividends, splits, and quote fields come from Yahoo Finance. Audited annual fundamentals come from SEC EDGAR company facts and are split-adjusted with the price feed's split history. Analyst EPS estimates come from Yahoo Finance and, for later fiscal years, Nasdaq. An optional `FMP_API_KEY` adds Financial Modeling Prep estimates.

The AAA corporate yield is read from FRED. The workbook prefers an effective yield, so Yearline uses ICE BofA AAA (`BAMLC0A1CAAAEY`) when it can, and shows Moody's seasoned Aaa (`AAA`) beside it. Set `FRED_API_KEY` (free at https://fred.stlouisfed.org/docs/api/api_key.html) when the public FRED file download is blocked. Until a yield loads, type one into the Graham panel.

Responses are cached in memory. Keys are read from the environment on the server and are not sent to the browser. Each viewer can load 40 tickers in 10 minutes. Cache misses, the calls that spend a provider's quota, are also capped at 20 a minute for the whole server. A repeat look at a ticker that is still cached does not spend that upstream budget.

## Graham formula

`V = EPS × (7 + g) × 4.4 / Y`

`g` is the growth rate in percent (10 means 10%). The acceptable buy price is intrinsic value times `(1 − margin)`. The default margin is 15%, so the factor is 85%, matching the workbook. The sheet's comparison of price and intrinsic value is price divided by intrinsic value; the panel also shows the dollar gap.

EPS and the growth rate are filled from trailing earnings and analyst estimates. If there is no analyst growth rate, the 3-year historical EPS growth rate is used and labeled.

## Overlay

Import a CSV or Excel file in the browser. A header row of years, or a date column plus numeric columns, becomes extra chart lines and table rows for that ticker. The file is not uploaded. The series and any Graham edits stay in this browser.

## Scripts

```bash
npm install
npm test
npm run dev
```
