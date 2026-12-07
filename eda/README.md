# Shopping behavior: exploratory dashboard

A separate exploratory companion to the narrative article. The original article and its October-November calculations are preserved.

## Scope

The author lists seven complete monthly archives, October 2019 through April 2020. This is the entire available period, not a full calendar year. Every source row is processed without sampling. Raw identifiers and event records remain in a private cache outside this repository; only aggregates are published.

The dashboard explores activity, calendar patterns, category mix, brands, recorded prices, sessions, browsing before purchase, observed-user cohorts and data quality. It uses Munzner's what/why/how framework: every chart states its data grain, analytical question, visual encoding and interaction. It does not attempt to use every chart type when several would answer the same question.

## Definitions that matter

- An event is a recorded product interaction, not a unique person, order or unit sold.
- Active users and buyers are distinct recorded user IDs within the stated period and category. Categories can overlap in users. Buyer reach is buyers divided by active users; it is not a causal conversion probability.
- A session is a `(user_id, user_session)` pair. Session views use all categories and assign each session to its first observed month. Elapsed session duration is not active browsing time. Sessions at the file boundaries may be incomplete.
- Products viewed before purchase count distinct product IDs in view events strictly earlier than the first purchase within the same recorded session. Same-second ordering is unresolved. Zero can mean no earlier recorded view, not no consideration.
- Purchase-event value is a sum of recorded prices, not verified revenue or customer spend. No reliable order, quantity, refund or cost fields are present. The source does not clearly document currency, so axes use recorded price units.
- Price summaries use finite nonnegative recorded purchase-event prices. Zero, negative, missing and invalid values are separately audited. Quantiles are computed from underlying rows for each selected period, never averaged across months.
- Observed-user cohorts begin in the first month an ID appears in these files, not necessarily the customer's first-ever visit. Retention is subsequent recorded activity, not an inferred account status. Future unobserved months remain blank.
- Missing brand/category labels remain visible. Chart labels and rates explicitly state when missing labels are excluded.
- Calendar dates and hours are UTC. Counts are not normalized by month length unless explicitly labeled. Weekday-hour intensity is normalized by the number of calendar occurrences of each weekday.

## Reproduction

Run from the repository root using Python 3.11 or newer. The pinned dependencies are in `eda/requirements.txt`. Processing every source requires roughly 30 GB for retained files, additional working space, and a reliable connection. The built dashboard requires no Python installation.

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r eda/requirements.txt
python -m playwright install chromium
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/test_analysis.py
python eda/scripts/validate.py
python eda/scripts/test_dashboard.py
```

The default private cache is `~/Library/Caches/si649-eda`. Override it with `--cache`. Downloads are resumable and retain their source archives. Compressed byte lengths and SHA-256 hashes are recorded; typed conversions are audited. Disk guards preserve existing files and stop before exhausting space. Source records are not silently deduplicated.

`data/eda.json` is the portable public aggregate bundle. `data/eda.js` carries the same values for local-file use. Serve `index.html` through GitHub Pages or open it directly in Chrome. D3 and fonts are bundled in the parent article's assets; no runtime third-party requests are required.

## Exploration inventory

| Section            | Views | Main analytical tasks                                                                              |
| ------------------ | ----: | -------------------------------------------------------------------------------------------------- |
| Overview           |     4 | Daily trends, event composition, buyer reach, recorded purchase value                              |
| Calendar           |     3 | Weekday-hour intensity, weekdays, hour-of-day profiles                                             |
| Products           |     5 | Category ranking, normalized reach, monthly mix, association, hierarchy                            |
| Brands and prices  |     5 | Brand ranking, price spread, price ranges, mean versus median, concentration                       |
| Sessions           |     5 | Event counts, observed outcomes, elapsed time, products viewed before purchase, purchase incidence |
| People and cohorts |     4 | Retention, first-observed/returning mix, purchase frequency, cumulative buyer reach                |
| Data quality       |     5 | Missing fields, event-type count matrix, prices, label consistency, event-specific missingness     |

The 31 views comprise 30 charts and one exact count matrix. Every view includes a what/why/how explanation and an exportable data table. Chart scope labels distinguish selected-period views from seven-month comparisons and all-category population views. [Evidence notes](findings.md) identify starting points for story development without changing the existing article.

## Verification

On December 6, 2026, the hand-countable fixture test and 2,280 source/aggregate reconciliation checks passed. Browser checks exercise every section, combined filters, small-category states, keyboard category selection, alternate scales, CSV export, and desktop/tablet/mobile layouts. QA artifacts are generated into the ignored `eda/qa/` directory.

The browser script additionally runs axe if `qa/axe.min.js` is available in the repository root. This optional QA dependency is not needed by the dashboard. The development run included that audit and reported no WCAG A/AA violations. Local validation reports are evidence of the checked version, not a claim of formal accessibility certification.

## Sources

Kechinov, M. (n.d.). _eCommerce behavior data from multi category store_ [Data set]. Kaggle. https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store

REES46. (n.d.). _Marketplace event archives_. https://data.rees46.com/datasets/marketplace/

Munzner, T. (2014). _Visualization analysis and design_. CRC Press. The course's what/why/how and task-abstraction guidance informs the design inventory.

Data collection is attributed to REES46's Open CDP project. Analysis and implementation were developed with AI assistance. This exploratory dashboard does not establish causal explanations, annual seasonality, or generalization to all online stores.
