# After the first view, what actually sells?

Team 13’s SI 649 article follows shopping activity at one online store from October 2019 through April 2020 (UTC). Five numbered figures answer questions for store owners. Each uses a different counting unit. [Published article](https://mustafa16192.github.io/si649-shopping-journeys/) · [Exploratory data atlas](eda/index.html) · [Source dataset](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store)

| Figure | Owner’s question | What gets counted |
| --- | --- | --- |
| 1. Sales by department | Which categories drove sales, and when? | Purchase-event prices and distinct purchasing sessions |
| 2. Recorded session outcomes | Which shopping steps appear together? | Distinct shopper-session pairs |
| 3. Shopping journey | What happened to the first product a shopper viewed? | One seven-day path per qualifying shopper |
| 4. Department and price heatmap | Which price segments merit a closer look? | One first eligible cart per shopper and department |
| 5. Price comparison | How do same-item and any-item purchase rates vary across price bands? | The same cart cohort as Figure 4 |

## How to read the figures and cohorts

**1. Sales.** Select a category to update the total sales and order count above the monthly line. Switch to the category ranking to compare the full seven-month period. The purchase event determines the month and department. Sales sum recorded prices, including repeated purchase events, in the dataset’s price units. The source has no order ID, so an order is a distinct shopper/session pair with a purchase in the selected scope. A session can span months or departments. Use the precomputed total for each scope when reporting orders. Across the store, 6,848,824 purchase events total 2,057,447,227.86 price units. Four events lack a complete shopper/session key and contribute only to sales. [Sales export](export_sales.py)

**2. Recorded session outcomes.** Storewide counts reproduce chart 19 of the EDA. The category filter classifies sessions using only events in that department and recalculates the denominator. Sessions with activity in several departments can appear in each. A purchase without an earlier recorded cart still counts as a purchase. [Session outcome export](export_session_outcomes.py)

**3. Journey.** The horizontal decision tree starts with 15,054,841 shoppers. Each enters once at their earliest observed view anywhere in the store. At that timestamp, all recorded events must be views of a single identifiable SKU, and seven full days of follow-up must be available. Filter by the first view’s category or month, or trace a branch. Fixed-height cards preserve each path. Connector widths scale logarithmically with the shopper count. Read the exact counts and toggle between the share of the parent step and the share of all qualifying views. Subsequent events can occur in another session, category, or month. [Journey export](export_journey_flow.py)

Follow the first cart before purchase, any further cart addition before purchase, and the observed purchase outcome. A purchase without an earlier cart remains visible. The seven-month extract contains three observed first-cart branches. The no-preceding-cart branch connects directly to its outcomes. Each outcome card checks every purchase in the window: a shopper who bought the viewed SKU and another SKU counts under the viewed SKU. “No purchase” refers to the seven-day window. [Journey renderer](journey_flow.js)

**Supplement: cross-selling.** The primary ranking counts pairs of distinct product-category and brand combinations within the same purchasing session. The department selector includes a pair when either member matches. The default cross-sell shortlist requires different product categories, above-baseline co-purchase rates, and at least two distinct shoppers. The other modes show frequent cross-category pairs or all frequent pairs. Compare how often B appears alongside A with how often B appears across all purchasing sessions. Frequency and lift describe observed associations. A recommendation experiment can test whether showing B increases joint sales. [Brand and category export](export_brand_pairs.py)

**Individual SKU pairs.** A basket is one identified shopper/session pair with a purchase, across the entire extract. Each SKU counts once per basket, even if its purchase event repeats. The filter includes pairs with either member in the chosen category, so cross-category pairs remain visible. The chart ranks up to 20 distinct pairs by joint basket count, requires at least two distinct shoppers, and breaks count ties by shopper count and then SKU IDs. Product labels use the source category, brand when available, and product ID. [Pair export](export_product_pairs.py) · [Pair renderer](product_pairs.js)

Select a pair to compare two rates. For products A and B, the conditional rate is **baskets with both / baskets with A**. The baseline is **baskets with B / all 5,449,934 purchase sessions**, including single-product sessions. Selecting a category changes eligible pairs and can orient A to that category. The baseline stays storewide. The atlas also contains a separate [category-pair study](eda/baskets.html).

**Supplement: time to purchase.** The storewide curve starts each shopper’s clock at their first observed view anywhere. A department selection starts a new clock at that shopper’s first observed view in the department and looks for a purchase in the same department. A shopper may qualify in multiple departments. The denominator contains only shoppers with full follow-up who purchased within seven days in the selected scope. The curve divides buyers who had purchased by each cutoff by those seven-day buyers. For example, the storewide 24-hour cutoff captures 789,078 buyers and misses 206,629 who bought later that week. Elapsed time includes time away from the site. [Timing analysis](eda/scripts/journeys.py)

**4. Heatmap and 5. Price comparison.** Both charts count the first recorded cart addition per shopper and department, requiring one identifiable item and a valid price at that time. Follow purchases strictly after the cart and within seven days. Figure 4 shows the same-item rate and number of shoppers, with a shared legend for five numeric ranges. Selecting a cell sets the first department and price band in Figure 5. The comparison toggles between purchasing that exact SKU and purchasing any product in the store. Both outcomes use the same denominator. [Department price export](export_department_prices.py)

The supplementary audience view uses the seven-month category counts from EDA 11. The supplementary subcategory price view follows first carts separately within each recorded subcategory. [Subcategory export](export_price_followthrough.py)

## Reproduce the article from the supplied aggregates

Run these commands from the article directory with Python 3.11 or newer. The normal build needs the public JSON files and bundled assets only. Chromium renders the default figures into the HTML so readers can see them with JavaScript disabled.

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
python build.py
python -m http.server 8000
```

Open [the local article](http://localhost:8000/) or open the generated `index.html` directly. The build reads `data/department_prices.json`, `data/price_followthrough.json`, the category totals from `eda/data/eda.json`, `data/sales.json`, `data/session_outcomes.json`, `data/full_flow.json`, `data/product_pairs.json`, `data/brand_pairs.json`, and the all-period curves in `eda/data/journeys.json`. It embeds the aggregates into the page. Keep the local scripts, stylesheet, and assets alongside the HTML when serving it.

## Recalculate the aggregates from source

The private cache defaults to `~/Library/Caches/si649-eda`. The ingestion step downloads and verifies all seven monthly archives and converts them to typed event Parquets. The EDA guide lists disk, memory, and network requirements. Use the same cache throughout if overriding the default with `--cache PATH`. [EDA reproduction guide](eda/README.md) · [Monthly source archives](https://data.rees46.com/datasets/marketplace/)

```sh
# In the environment created above, from the article directory
pip install -r eda/requirements.txt
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/journeys.py
python export_sales.py
python export_price_followthrough.py
python export_department_prices.py
python export_session_outcomes.py
python export_journey_flow.py
python export_product_pairs.py
python export_brand_pairs.py
python build.py
```

The article exporters use the seven-month event data. The purchase-timing supplement uses the EDA journey output directly. The category-pair supplement can be regenerated separately with `python revamp_data.py` followed by `python eda/render_baskets.py`.

Run `python test_browser.py` to check the rendered article and category interactions.

Christopher Lee, Mustafa Mirza, and Issaram Laouan developed the article with AI assistance.

### Chart interface

The four main figures share a component stylesheet and locally bundled Ant Design controls. Search the product subcategory selector to move directly to a product type. The bundled controls work offline alongside the generated article. To rebuild them after changing the component source, run `npm ci` and `npm run build` in `viz-controls/`, then run `python build.py` in the article directory. The ordinary article build uses the committed bundle.
