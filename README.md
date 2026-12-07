# What happens after “Add to cart”?

Team 13’s SI 649 data journalism article follows shoppers across all 13 recorded top-level departments, with a separate group for missing category labels, from a first product view to a first cart and the item purchased within a week. [Read the article](https://mustafa16192.github.io/si649-shopping-journeys/) · [Explore the 38-view data atlas](https://mustafa16192.github.io/si649-shopping-journeys/eda/).

The opening research comparison ranks the six next-event paths by either the count of shoppers with no storewide purchase within seven days or their rate within each path. The all-department ranking compares the same-item-view path across the store. Figure 1 identifies the largest group for investigation. Figure 2 summarizes one department’s reach and timing. Figure 3 compares next-action probabilities for any two departments. Selecting an action carries the focus department into Figure 4, which traces its shoppers to three seven-day outcomes. The classification describes observed journeys and supports choosing a usability study.

## Open the project

Open `index.html` in a browser or serve this directory with `python3 -m http.server 8000`. All fonts, chart code and aggregated data are included. The default figures also work with JavaScript disabled.

## Rebuild and test

Use Python 3.11 or newer. From this directory run:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
python build.py
python test_data.py
python test_browser.py
```

`template.html` contains the article. `app.js` draws the four figures and links the controls. `styles.css` handles layout. The build uses Chromium to render the initial charts into ordinary HTML. To check a deployment, run `python test_browser.py --url https://mustafa16192.github.io/si649-shopping-journeys/`.

## Recalculate from the event files

The analysis uses all seven monthly REES46 marketplace archives, October 2019 through April 2020. [Kaggle description](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store) · [Source archives](https://data.rees46.com/datasets/marketplace/).

The checked-in file `data/aggregates.json` contains only department counts and summary times. To rebuild it from raw records, follow the disk and dependency guidance in [the EDA instructions](eda/README.md). Then run the two article commands below. The documented EDA steps create the seven typed files and `journeys-v1.duckdb`. Both pipelines accept `--cache` to change the location of the private data.

```sh
pip install -r eda/requirements.txt
python eda/scripts/ingest.py --jobs 2
python eda/scripts/analyze.py
python eda/scripts/journeys.py
python export_data.py
python build.py
python test_data.py
```

Each eligible viewer enters once per department. The ordered funnel counts a first category cart strictly after entry and before the first recorded category purchase if one occurs. The timeline uses only complete ordered paths. The second analysis starts an independent clock at the first cart in the department. Entry requires one identifiable carted product and no other event type at the anchor timestamp. We search storewide for the next strictly later event and for purchases before seven days elapse. Month-end entries continue into the next calendar file. All seven days must fit in the records. Same-second mixed next actions form a separate branch. A user can appear in both departments.

Both rates and exact counts are available in the figures. The outcome groups are mutually exclusive. Buying the carted item, including alongside other products, enters the first group. Buying only other products enters the second. The third group has no recorded purchase within the window. The month selector is the month of cart entry for the linked figures.

The article and analysis were developed with AI assistance. Team members are Christopher Lee, Mustafa Mirza and Issaram Laouan. The earlier two-month article can be found in the repository history at commit `da83eb9`.
