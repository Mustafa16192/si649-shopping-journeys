# After the first view, what actually sells?

Team 13’s SI 649 article follows shopping activity at one online store from October 2019 through April 2020 (UTC). Five numbered figures answer questions for store owners. Each uses a different counting unit. [Published article](https://mustafa16192.github.io/si649-shopping-journeys/) · [Exploratory data atlas](eda/index.html) · [Source dataset](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store)

| Figure | Owner’s question | What gets counted |
| --- | --- | --- |
| 1. Sales by department | Which categories drove sales, and when? | Purchase-event prices and distinct purchasing sessions |
| 2. Shopping funnel | How many shoppers reach each step? | The seven-day first-view cohort, split by cart and purchase outcomes |
| 3. Shopping journey | What happened to the first product a shopper viewed? | One seven-day path per qualifying shopper |
| 4. Department and price heatmap | Which price segments merit a closer look? | One first eligible cart per shopper and department |
| 5. Price comparison | How do same-item and any-item purchase rates vary across price bands? | The same cart cohort as Figure 4 |

## How to read the figures and cohorts

**1. Sales.** Select a category to update the total sales and order count above the monthly line. Switch to the category ranking to compare the full seven-month period. The purchase event determines the month and department. Sales sum recorded prices, including repeated purchase events, in the dataset’s price units. The source has no order ID, so an order is a distinct shopper/session pair with a purchase in the selected scope. A session can span months or departments. Use the precomputed total for each scope when reporting orders. Across the store, 6,848,824 purchase events total 2,057,447,227.86 price units. Four events lack a complete shopper/session key and contribute only to sales. [Sales export](export_sales.py)


**2. Shopping funnel.** The funnel rolls up the decision-tree paths. Shoppers who carted before any purchase enter the cart stage. Those who purchased without a preceding cart appear separately, and nonbuyers are split by whether they carted. Select a first-view category to recalculate the counts.

**3. Journey.** The horizontal decision tree starts with 15,054,841 shoppers. Each enters once at their earliest observed view anywhere in the store. At that timestamp, all recorded events must be views of a single identifiable SKU, and seven full days of follow-up must be available. Filter by the first view’s category or month, or trace a branch. Fixed-height cards preserve each path. Connector widths scale logarithmically with the shopper count. Read the exact counts and toggle between the share of the parent step and the share of all qualifying views. Subsequent events can occur in another session, category, or month. [Journey export](export_journey_flow.py)

Follow the first cart before purchase, any further cart addition before purchase, and the observed purchase outcome. A purchase without an earlier cart remains visible. The seven-month extract contains three observed first-cart branches. The no-preceding-cart branch connects directly to its outcomes. Each outcome card checks every purchase in the window: a shopper who bought the viewed SKU and another SKU counts under the viewed SKU. “No purchase” refers to the seven-day window. [Journey renderer](journey_flow.js)

**4. Heatmap and 5. Price comparison.** Both charts count the first recorded cart addition per shopper and department, requiring one identifiable item and a valid price at that time. Follow purchases strictly after the cart and within seven days. Figure 4 shows the same-item rate and number of shoppers, with a shared legend for five numeric ranges. Selecting a cell adds its department and opens the selected price band in Figure 5. Clear the department selector to pool eligible cart and buyer counts within each price band. Each selected department adds its own line. The comparison toggles between purchasing that exact SKU and purchasing any product in the store. Both outcomes use the same denominator. [Department price export](export_department_prices.py)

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

Open [the local article](http://localhost:8000/) or open the generated `index.html` directly. The build reads `data/department_prices.json`, `data/sales.json`, and `data/full_flow.json`. It embeds the aggregates into the page. Keep the local scripts, stylesheet, and assets alongside the HTML when serving it.

## Recalculate the aggregates from source

The private cache defaults to `~/Library/Caches/si649-eda`. The ingestion step downloads and verifies all seven monthly archives and converts them to typed event Parquets. The EDA guide lists disk, memory, and network requirements. Use the same cache throughout if overriding the default with `--cache PATH`. [EDA reproduction guide](eda/README.md) · [Monthly source archives](https://data.rees46.com/datasets/marketplace/)

```sh
# In the environment created above, from the article directory
pip install -r eda/requirements.txt
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/journeys.py
python export_sales.py
python export_department_prices.py
python export_journey_flow.py
python build.py
```

The article exporters use the seven-month event data. The exploratory category-pair view can be regenerated separately with `python revamp_data.py` followed by `python eda/render_baskets.py`.

Run `python test_browser.py` to check the rendered article and category interactions.

Christopher Lee, Mustafa Mirza, and Issaram Laouan developed the article with AI assistance.

### Chart interface

The five main figures share a component stylesheet and locally bundled Ant Design controls. Search the product subcategory selector to move directly to a product type. The bundled controls work offline alongside the generated article. To rebuild them after changing the component source, run `npm ci` and `npm run build` in `viz-controls/`, then run `python build.py` in the article directory. The ordinary article build uses the committed bundle.
