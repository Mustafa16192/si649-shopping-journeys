# A visit ends. The shopping may not.

A general-reader editorial explainer built for Team 13, SI 649. Open `index.html` directly in Chrome. It also works on a static web server, including a GitHub Pages project subdirectory. There is no backend, login, analytics service, or runtime third-party request.

## Shared article

[Read the article](https://Mustafa16192.github.io/si649-shopping-journeys/)

This is the current working version for team review. GitHub Pages publishes the root of the `main` branch. To publish an update, commit the rebuilt article and push to `main`.

## What changed

This is a new article, not an overwritten evidence report. The original Google Docs, project sketches, check-in and `../story-evidence/` analysis are unchanged. The existing cohort calculations are reused, not redefined to obtain a stronger story.

The article separates three questions:

1. Which seven-day buyers are missed by an initial-session-only measure?
2. Among all eligible category viewers, how does recorded purchase share accumulate over a week?
3. Why can the mean purchase time be measured in hours while the median is measured in minutes?

The story follows three discoveries: a session misses buyers, buyers are not all viewers, and the average hides the split between early and later purchases. The first graphic can switch between buyers and all eligible viewers while preserving its buyer counts. The second follows all eligible viewers over time. The third returns to buyers only. Every graphic states its denominator. Interactions are local to each figure, so changing one category does not silently rewrite another section or the article's fixed examples.

## Reproduce

Python 3.13 was used. Run the commands below in an isolated Python environment.

```sh
python -m pip install -r requirements.txt
python build.py
python -m unittest -v test_data.py
python test_browser.py
```

The public aggregate data and bundled assets are included. Rebuilding the page does not require the source CSVs, private database, or an internet connection. Browser QA requires installed Google Chrome. Its first full run downloads a pinned axe-core test dependency into `qa/`; axe is not loaded by the article.

To regenerate the public aggregates from the previously validated private cohort database:

```sh
python export_data.py --database /absolute/path/to/analysis.duckdb
python build.py
python test_browser.py --preview
python -m unittest -v test_data.py
python test_browser.py
```

See `../story-evidence/README.md` for source ingestion, cohort construction, and source checksums. `export_data.py` opens that database read-only and reconciles its counts and timing summaries to the existing evidence CSVs. It only writes aggregate files in this article folder.

`fetch_assets.py` downloads D3 7.9.0 and the two openly licensed variable fonts. Run it only when restoring bundled resources. Asset URLs, sizes, hashes and licenses are retained under `assets/`.

`build.py` substitutes values into `template.html` using `data/aggregates.json`. It builds readable text, default bars, explanatory statistics, and data tables without requiring JavaScript. Browser QA then captures the actual responsive D3 defaults as SVGs and rebuilds the page with desktop and mobile no-JavaScript graphics. No screenshots of data are used for the live interactive charts.

## Data contract and definitions

`data/aggregates.json` is the portable public source. `aggregates.js` exposes the same data to a local `file://` page without a fetch server. Both are generated together; do not edit them independently.

Each category contains `viewers`, `initial`, `later`, `buyers`, `buyers24`, exact `meanHours` and `medianHours`, 168 hourly purchase counts, 60 minute counts for the first hour, and 169 cumulative hourly checkpoints including time zero. Counts use one eligible user-category pair, not events, orders, revenue, or additive unique people across categories.

All five categories use the existing complete-seven-day cohort. Purchase-time intervals are right-closed, `(0, 1 hour]`, `(1 hour, 2 hours]`, and so on. The purchase at exactly seven days belongs in the final bin. Initial-session and 24-hour measures are not assumed to be nested because some recorded sessions exceed a day.

The cumulative line shows hourly checkpoints with step-after interpolation. It is not a second-by-second event trace. Both categories share a fixed vertical domain across all pair selections. The timing graphic presents four exhaustive, non-overlapping time categories alongside a first-hour histogram with 60 one-minute bins. Their boundaries are one hour, one day, three days, and seven days. The groups have unequal durations and are explicitly labeled as categories, not equal-width time bins. Every timing percentage uses all seven-day buyers. Both panels keep fixed scales across product categories. The exact median is marked in the minute chart; the mean is reported above and explicitly identified as outside the close-up.

No user IDs, session IDs, or event-level records are shipped. The aggregate export contains approximately 11 KB of data. Original event files cover October and November 2019 only. Nothing is represented as a worldwide, causal, or complete holiday-season finding.

## Editorial and design decisions

Confirmed with the user: general readers, an editorial explainer rather than immersive scrollytelling, and a warm editorial aesthetic. The resulting hierarchy uses Newsreader headings, Source Sans 3 body and chart text, a warm white ground, restrained rust and blue, an approximately 680px text measure and wider graphics.

The first graphic uses proportional bars and direct labels, with a selectable count explanation and a denominator toggle. For example, the same 4,424 later-only furniture buyers are 48.9% of buyers but 1.11% of viewers. The comparison uses common scales, line styles and direct category labels. The third graphic replaces the sparse seven-day histogram with labeled time groups and a visible first-hour distribution, alongside exact mean and median values. No diagonal annotation can be mistaken for a data line. Each interaction answers a specific follow-up question, and all central findings are visible by default.

The methods are expandable, not omitted. The cart analysis was removed from the central story because of unexplained recording differences across months. Brand-price comparisons were omitted because they do not advance this narrative. The reported mean/median differences do not establish motives or active shopping time.

The D3 skill's margin, scale, data-join and responsive-container patterns were adapted from its supplied templates to vanilla JavaScript. Its demonstration data, React wrappers, decorative animations and unconstrained zoom were not used. The cohort-analysis skill informed fixed follow-up and denominator checks; the browser-automation skill informed isolated browser contexts and user-facing interaction tests.

## Verification

`test_data.py` checks aggregate reconciliation, exact time boundaries, published findings, denominator switching, exhaustive time groups, generated copy, and malformed data rejection. `test_browser.py` checks desktop/tablet/mobile rendering, keyboard and touch controls, denominator switching, category selection, hourly checkpoints, timing-group reconciliation, fixed chart scales, accessible data tables, no-JavaScript defaults, reduced motion, horizontal reflow and the initial payload. It runs axe-core against WCAG A/AA rules and writes the actual results to `qa/browser-results.json`.

Screenshots at 390px, 768px and 1440px, plus chart close-ups, are generated into `qa/` for manual visual inspection. Automated checks are not a claim of usability testing with real readers or full accessibility certification.

## Sources and credits

- [Kaggle dataset](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store), provided by [REES46](https://rees46.com/).
- [D3 curve documentation](https://d3js.org/d3-shape/curve), for explicit interpolation choices.
- [W3C complex-image guidance](https://www.w3.org/WAI/tutorials/images/complex/), for descriptive text and table alternatives.
- D3 is ISC licensed. Newsreader and Source Sans 3 are SIL Open Font License fonts; licenses are bundled.

Analysis and implementation developed with AI assistance. The article identifies the team but does not imply that any member independently authored this implementation.

## Handoff boundary

This repository contains the article implementation, source template, exporter, aggregate data, bundled assets and tests. The raw event files and private analysis database are not included. `qa/` and local environments are excluded from version control. Publishing the article does not submit anything to Canvas or edit the team's Google Docs.
