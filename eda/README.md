# Shopping behavior: exploratory dashboard

A separate exploratory companion to the narrative article. The article covers store visits, sales and seven-day shopping outcomes across all recorded departments over the same seven months.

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

Run from the repository root using Python 3.11 or newer. The pinned dependencies are in `eda/requirements.txt`. The full pipeline currently retains about 40 GB and allows up to 24 GB of temporary workspace. Start with at least 80 GB free to leave working space and a disk reserve, plus a reliable connection. The journey stage uses a 6 GB DuckDB memory budget. The built dashboard requires no Python installation.

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r eda/requirements.txt
python -m playwright install chromium
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/journeys.py
python eda/scripts/test_analysis.py
python eda/scripts/test_journeys.py
python eda/scripts/validate.py
python eda/scripts/validate_journeys.py
python eda/scripts/test_dashboard.py
```

The default private cache is `~/Library/Caches/si649-eda`. Override it with `--cache`. Downloads are resumable and retain their source archives. Compressed byte lengths and SHA-256 hashes are recorded; typed conversions are audited. Disk guards preserve existing files and stop before exhausting space. Source records are not silently deduplicated.

`data/eda.json` is the portable public aggregate bundle. `data/eda.js` carries the same values for local-file use. Serve `index.html` through GitHub Pages or open it directly in Chrome. D3 and fonts are bundled in the parent article's assets; no runtime third-party requests are required.

## Exploration inventory

| Section            | Views | Main analytical tasks                                                                                                 |
| ------------------ | ----: | --------------------------------------------------------------------------------------------------------------------- |
| Overview           |     4 | Daily trends, event composition, buyer reach, recorded purchase value                                                 |
| Calendar           |     3 | Weekday-hour intensity, weekdays, hour-of-day profiles                                                                |
| Products           |     5 | Category ranking, normalized reach, monthly mix, association, hierarchy                                               |
| Brands and prices  |     5 | Brand ranking, price spread, price ranges, mean versus median, concentration                                          |
| Sessions           |     5 | Event counts, observed outcomes, elapsed time, products viewed before purchase, purchase incidence                    |
| People and cohorts |     4 | Retention, first-observed/returning mix, purchase frequency, cumulative buyer reach                                   |
| Data quality       |     5 | Missing fields, event-type count matrix, prices, label consistency, event-specific missingness                        |
| Seven-day journeys |     7 | Purchase timing, mean/median, initial-session gap, sessions through purchase, transitions, viewed prices, sensitivity |

The 38 views comprise 37 charts and one exact count matrix. Every view includes a what/why/how explanation and an exportable data table. Chart scope labels distinguish selected-period views from seven-month comparisons and all-category population views. [Evidence notes](findings.md) identify starting points for story development for the article and further analysis.

## Seven-day journey definitions

The seven added views answer six further questions: purchase timing across cohorts, initial-session versus later purchasing, recorded sessions through purchase, event transitions, viewed price versus later same-product purchase, and sensitivity to recording limitations.

- Entry is the first recorded view per user and recorded top-level category across the complete files. The All category is computed separately from each user's first view anywhere. Categories can overlap in users; category counts must not be summed into a unique-user total.
- Each eligible entry receives the same half-open interval, `[entry, entry + 7 days)`. Its entire window must fit before May 1, 2020. The final seven days provide follow-up but cannot generally supply new entries. Entry month is not activity month, acquisition month, or necessarily a customer's first-ever visit.
- Category outcomes are recorded purchases in the selected category. Same-timestamp views and purchases count at elapsed time zero, with unknown within-second ordering explicitly noted. Timing means and medians use seven-day buyers only; cumulative curves can switch to the all-viewer denominator.
- Initial-session comparisons require one unambiguous nonmissing session ID at entry. Both rates use those same eligible users. A buyer is missed by an initial-session-only measure if no purchase occurs under that ID during the seven-day window. The ID can span multiple actual visits.
- Sessions through purchase count distinct session IDs between entry and the first-purchase timestamp, inclusive. Journeys with any missing session ID in that interval are excluded from that distribution and counted separately. Simultaneous IDs are counted without inferring their order.
- Transition states group event types sharing one timestamp; multiple types become Simultaneous. Adjacent timestamp states, including repeated states, are counted until the first purchase or the end of follow-up. End marks the final observed timestamp, not a verified site exit. Row percentages describe transitions, not independent users or causal probabilities.
- Price exposure is the price on one unambiguous first-viewed product at entry, never its later purchase price. The outcome is a purchase of that exact product within seven days, regardless of a subsequent category-label change. Ambiguous products/prices and missing, negative or nonfinite prices are excluded from this view. Counts are reported, and groups below 100 exposures are flagged.
- Sensitivity comparisons restrict the original cohort without moving entry times or deleting outcome events. They check known entry labels, one entry product with stable known labels, windows without flagged recording dates, an unambiguous initial session observed for no more than 24 hours, and all conditions together. The populations change, so differences are not estimates of a causal correction.

A UTC date is flagged if it has at least 100,000 view events and fewer than 0.0001 purchase events per view. This diagnostic rule flags November 15, January 2, April 20 and April 21 in these files. It does not establish that tracking failed on those dates. Affected seven-day windows are excluded in the corresponding sensitivity variant.

`journeys.py` reads the existing private `eda.duckdb`, partitions expensive work by entry month, and retains resumable intermediate stages in a separate versioned cache. Transition calculations further partition by user hash, keeping every user's sequence intact. It does not sample the analysis. `validate_journeys.py` additionally reconstructs a deterministic slice of raw user histories independently in Python for verification. That verification slice is not the source of the published estimates. Change the pipeline version when changing definitions or source inputs; never reuse old checkpoints under different rules.

The new aggregate exports are `data/journeys.json` and `data/journeys.js`. All event-level identifiers remain private. The dashboard defines its view-anchored journeys separately from the article’s cart-anchored follow-up.

## Verification

On December 6, 2026, the original hand-countable fixture test and 2,280 source/aggregate reconciliation checks passed. The added journey fixture covers boundary timestamps, ambiguous entry IDs, missing sessions and changing product labels. An additional 7,691 journey checks passed, including independent reconstruction of 5,366 journeys from 43,666 raw events. The 183 browser assertions exercise all 38 views, combined filters, small-category states, keyboard category selection, alternate scales and denominators, CSV export, and desktop/tablet/mobile layouts. QA artifacts are generated into the ignored `eda/qa/` directory.

The browser script additionally runs axe if `qa/axe.min.js` is available in the repository root. This optional QA dependency is not needed by the dashboard. The development run included that audit and reported no WCAG A/AA violations. Local validation reports are evidence of the checked version, not a claim of formal accessibility certification.

## Sources

Kechinov, M. (n.d.). _eCommerce behavior data from multi category store_ [Data set]. Kaggle. https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store

REES46. (n.d.). _Marketplace event archives_. https://data.rees46.com/datasets/marketplace/

Munzner, T. (2014). _Visualization analysis and design_. CRC Press. The course's what/why/how and task-abstraction guidance informs the design inventory.

Data collection is attributed to REES46's Open CDP project. Analysis and implementation were developed with AI assistance. This exploratory dashboard does not establish causal explanations, annual seasonality, or generalization to all online stores.
