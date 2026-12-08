# What happens after “Add to cart”?

Team 13’s SI 649 data journalism article follows shoppers across all 13 recorded top-level departments, with a separate group for missing category labels, from a first product view to a first cart and the item purchased within a week. [Read the article](https://mustafa16192.github.io/si649-shopping-journeys/) · [Explore the 38-view data atlas](https://mustafa16192.github.io/si649-shopping-journeys/eda/).

Figure 1 follows the monthly storewide viewing funnel. Figure 2 identifies the most common action after the first cart in each department. Figure 3 compares seven-day purchase outcomes after a view of the carted item or another item. Figure 4 follows the selected group to purchases of the original item or other items. The [basket analysis](eda/baskets.html) reports every category pair that met the discovery threshold, including pairs that fell below the criteria in later months.

## Open the project

Open `index.html` in a browser or serve this directory with `python3 -m http.server 8000`. All fonts, chart code and aggregated data are included. The default figures also work with JavaScript disabled.

## Rebuild and test

Use Python 3.11 or newer. From this directory run:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
python eda/render_baskets.py
python build.py
python -m unittest test_revamp_data
python test_browser.py
```

`template.html` contains the article. `app.js` draws the four figures and links the controls. `styles.css` handles layout. The build uses Chromium to render the initial charts into ordinary HTML. To check a deployment, run `python test_browser.py --url https://mustafa16192.github.io/si649-shopping-journeys/`.

## Recalculate from the event files

The analysis uses all seven monthly REES46 marketplace archives, October 2019 through April 2020. [Kaggle description](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store) · [Source archives](https://data.rees46.com/datasets/marketplace/).

The site reads anonymous aggregates from `data/store.json`. The checked-in export and EDA data can rebuild both HTML pages offline after dependencies are installed. Recalculating from raw events requires the disk space and cache described in [the EDA instructions](eda/README.md). Run from the article root:

```sh
pip install -r eda/requirements.txt
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/journeys.py
python revamp_data.py
python eda/render_baskets.py
python -m unittest test_revamp_data
python build.py
```

`revamp_data.py --cache PATH` reads seven monthly event Parquets, their ingestion profiles, and the storewide cohort in `journeys-v1.duckdb`. The EDA scripts supply population counts, price distributions, and recording flags. The exporter checks every subtotal before replacing its output. `eda/render_baskets.py --data PATH --output PATH` also works with a custom export location.

## Storewide data contract

- `funnel` has seven entry months plus `All`. Each row contains `month, n, cart, buy` and mean elapsed hours to cart and purchase among ordered completers. A shopper enters at their first observed view anywhere in the store. The first observed cart must follow the view and precede the first observed purchase if one exists. All milestones must fall inside the seven-day window.
- `paths` has one row for every combination of `cat, month, path`, with integer counts `n, buy, same`. Those counts mean qualifying shoppers, any buyers, and buyers of the original item respectively. Each axis has an `All` total. Missing or inconsistent anchor category labels form `Unknown`. Shoppers enter once at their first observed cart anywhere in the store. Entry requires one identifiable product, exclusively cart events at the first timestamp, and a full seven days available before May 1, 2020 UTC.
- A strictly later event can occur in another session, department, or calendar month. Path `same` means the next action was a view of the carted item, `other` a different item view, `cart` another cart addition of any product, and `buy` a purchase. Distinct action classes sharing the earliest later timestamp form `tie`. Path `none` means no later classified event within the window. Subtracting `same` from `buy` gives buyers of only other products.
- `basket.profile` summarizes purchase sessions. `basket.candidates` includes every discovery pair with at least 500 joint sessions, and `basket.rules` contains the replicated subset. Each has category codes `a, b`, a `replicated` flag, and `periods` keyed by `discovery`, `2020-03`, `2020-04` and both holdout keys prefixed with `short-`. Period records contain total baskets, antecedent and consequent counts, joint count (`both`), support, confidence, baseline, and lift. Proportions are fractions. Basket direction is alphabetical. Full itemset and holdout definitions appear on the [results page](eda/baskets.html).
- `eda` contains source profiles, event totals, missing values, price bins, unique entity counts, and dates flagged by the recording check. `qa` reports cube reconciliation and the number of department-months where the same-item view led.

The article and analysis were developed with AI assistance. Team members are Christopher Lee, Mustafa Mirza and Issaram Laouan. The earlier two-month article can be found in the repository history at commit `da83eb9`.

## Monthly category sales

Run `python export_sales.py` after EDA ingestion to rebuild `data/sales.json` from the seven cached monthly event Parquets. Use `--cache PATH` to select another EDA cache or `--output PATH` for a separate export. Each row contains `cat`, `month`, `sales`, and `orders`. Category is the purchased product’s top-level department, with `Unknown` for missing labels. Month is the purchase event’s UTC calendar month (`YYYY-MM`). Either axis can be `All`. Use the matching rollup row for each dashboard total.

Sales sum the recorded price of every purchase event, including repeated events, to the cent. Returns, quantities and realized revenue cannot be verified from these records. The dataset has no order ID, so orders count distinct (user ID, session ID) pairs with a purchase in the selected scope. A session purchasing in two categories or months counts once in each and once in their combined scope. Adding order counts across categories or months can therefore double-count sessions.

The October 2019 through April 2020 extract contains 6,848,824 purchase events totaling 2,057,447,227.86 in recorded sales. Four events lack a complete user/session key and contribute only to sales. The 5,449,934 distinct identified purchasing sessions reconcile with the basket profile in `data/store.json`. The exporter checks the overall sales and order counts against the source purchases and reconciles sales across both axes.
