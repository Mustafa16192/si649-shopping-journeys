"""Build the article's anonymous aggregates from the companion EDA cache."""
import argparse
import json
from datetime import date
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent
CATEGORIES = ("electronics", "furniture")
MONTHS = [date(2019, month, 1) for month in (10, 11, 12)] + [
    date(2020, month, 1) for month in (1, 2, 3, 4)
]


def records(conn, sql, parameters=()):
    result = conn.execute(sql, parameters)
    columns = [field[0] for field in result.description]
    return [dict(zip(columns, row)) for row in result.fetchall()]


def funnel_rows(database):
    with duckdb.connect(str(database), read_only=True) as con:
        return records(con, """
            SELECT category, count(*) viewers,
                   count(*) FILTER (WHERE first_cart > start_time AND
                         (first_purchase IS NULL OR first_cart < first_purchase)) carted,
                   count(*) FILTER (WHERE first_cart > start_time AND first_cart < first_purchase) bought,
                   avg(cart_seconds) FILTER (WHERE first_cart > start_time AND first_cart < first_purchase) / 3600 mean_cart,
                   avg(delay_seconds) FILTER (WHERE first_cart > start_time AND first_cart < first_purchase) / 3600 mean_purchase,
                   median(delay_seconds) FILTER (WHERE first_cart > start_time AND first_cart < first_purchase) median_purchase_seconds
            FROM j_metrics WHERE category IN (?, ?) GROUP BY category ORDER BY category
        """, CATEGORIES)


def cart_paths(con, events, end):
    """One first cart per user and department; include the entire following week."""
    con.from_parquet([str(path) for _, path in events]).create_view("all_events", replace=True)
    con.execute("""
        CREATE TEMP TABLE anchors AS
        SELECT user_id, split_part(category_code, '.', 1) category, min(ts) t
        FROM all_events WHERE event_type='cart' AND split_part(category_code,'.',1) IN (?,?)
        GROUP BY user_id,category
    """, CATEGORIES)
    coverage = records(con, """
        SELECT category, count(*) first_carts, count(*) FILTER (WHERE t + INTERVAL '7 days' <= ?::TIMESTAMP) eligible
        FROM anchors GROUP BY category ORDER BY category
    """, [end])
    for index, (month, file) in enumerate(events):
        print("Following carts from", month.isoformat(), flush=True)
        con.from_parquet(str(file)).create_view("entry_events", replace=True)
        # Every qualifying window touches at most the entry month and its calendar successor.
        con.from_parquet([str(p) for _, p in events[index:index + 2]]).create_view("followup", replace=True)
        con.execute("""
            CREATE OR REPLACE TEMP TABLE batch AS
            SELECT a.user_id, a.category, a.t, min(e.product_id) pid
            FROM anchors a JOIN entry_events e ON a.user_id=e.user_id AND a.t=e.ts
            WHERE date_trunc('month', a.t)=? AND a.t + INTERVAL '7 days' <= ?::TIMESTAMP
            GROUP BY a.user_id,a.category,a.t
            HAVING count(DISTINCT e.product_id)=1 AND bool_and(e.product_id IS NOT NULL AND e.event_type='cart')
        """, [month, end])
        verb = "CREATE TEMP TABLE paths AS" if index == 0 else "INSERT INTO paths"
        con.execute(verb + """
            WITH times AS (
                SELECT b.user_id, b.category, b.t,
                       min(e.ts) FILTER (WHERE event_type='view' AND e.product_id=b.pid) same_view,
                       min(e.ts) FILTER (WHERE event_type='view' AND e.product_id<>b.pid) other_view,
                       min(e.ts) FILTER (WHERE event_type='cart') cart,
                       min(e.ts) FILTER (WHERE event_type='purchase') purchase,
                       min(e.ts) FILTER (WHERE event_type='purchase' AND e.product_id=b.pid) same_purchase
                FROM batch b LEFT JOIN followup e ON b.user_id=e.user_id AND e.ts>b.t AND e.ts<b.t + INTERVAL '7 days'
                GROUP BY b.user_id,b.category,b.t
            ), firsts AS (
                SELECT *, least(same_view, other_view, cart, purchase) next_t FROM times
            )
            SELECT category, strftime(t,'%Y-%m') entry_month,
                CASE WHEN next_t IS NULL THEN 'No later event'
                     WHEN (coalesce(next_t=same_view,false)::INT + coalesce(next_t=other_view,false)::INT
                         + coalesce(next_t=cart,false)::INT + coalesce(next_t=purchase,false)::INT)>1 THEN 'Tied actions'
                     WHEN next_t=same_view THEN 'Viewed carted item'
                     WHEN next_t=other_view THEN 'Viewed another item'
                     WHEN next_t=purchase THEN 'Purchase' ELSE 'Cart again' END path,
                epoch(next_t-t) / 3600 next_hours, purchase IS NOT NULL bought, same_purchase IS NOT NULL same_bought
            FROM firsts
        """)
    rows = records(con, """
        SELECT category, coalesce(entry_month,'All') period, coalesce(path,'All') path,
               count(*) n, count(*) FILTER (WHERE bought) buyers, count(*) FILTER (WHERE same_bought) same_buyers,
               median(next_hours) median_next
        FROM paths GROUP BY GROUPING SETS ((category),(category,path),(category,entry_month),(category,entry_month,path))
        ORDER BY category,period,path
    """)
    return coverage, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home() / "Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT / "data/aggregates.json")
    args = parser.parse_args()
    events = [(month, args.cache / "events" / month.strftime("%Y-%b.parquet")) for month in MONTHS]
    for _, path in events:
        if not path.is_file():
            parser.error(f"Missing {path}. Run the EDA ingestion first.")
    funnel = funnel_rows(args.cache / "journeys-v1.duckdb")
    with duckdb.connect() as con:
        con.execute("SET memory_limit='5GB'")
        con.execute("SET threads=3")
        con.execute("SET preserve_insertion_order=false")
        con.execute("SET temp_directory=?", [str(args.cache / "analysis-tmp")])
        coverage, rows = cart_paths(con, events, date(2020, 5, 1))
    bundle = dict(funnel=funnel, coverage=coverage, rows=rows)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    pending = args.output.with_suffix(".tmp")
    pending.write_text(json.dumps(bundle, allow_nan=False, separators=(",", ":")) + "\n")
    pending.replace(args.output)


if __name__ == "__main__":
    main()
