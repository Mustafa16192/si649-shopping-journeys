"""Export monthly purchase value and distinct purchasing sessions by department."""

import argparse
import json
from pathlib import Path

import duckdb

from export_data import MONTHS, ROOT


def export(cache, output):
    files = [str(cache / "events" / month.strftime("%Y-%b.parquet")) for month in MONTHS]
    with duckdb.connect() as db:
        db.execute("""
            CREATE TEMP TABLE purchases AS
            SELECT coalesce(nullif(split_part(trim(category_code), '.', 1), ''), 'Unknown') cat,
                   strftime(ts, '%Y-%m') AS month, price::DECIMAL(18,2) AS amount,
                   user_id, session_id
            FROM read_parquet(?) WHERE event_type = 'purchase'
        """, [files])
        source = db.execute("""
            SELECT count(*), sum(amount), count(DISTINCT (user_id, session_id))
                       FILTER (WHERE user_id IS NOT NULL AND session_id IS NOT NULL),
                   count(*) FILTER (WHERE month IS NULL)
            FROM purchases
        """).fetchone()
        if source[3]:
            raise ValueError("Purchase events without timestamps cannot be assigned to a month")
        rows = db.execute("""
            SELECT coalesce(cat, 'All'), coalesce(month, 'All'), sum(amount),
                   count(DISTINCT (user_id, session_id))
                       FILTER (WHERE user_id IS NOT NULL AND session_id IS NOT NULL)
            FROM purchases GROUP BY CUBE(cat, month) ORDER BY 1, 2
        """).fetchall()

    totals = {(cat, month): (amount, orders) for cat, month, amount, orders in rows}
    if totals['All', 'All'] != source[1:3]:
        raise ValueError("Storewide totals failed reconciliation")
    for (cat, month), (amount, _) in totals.items():
        if cat == 'All' and sum(v for c, m, v, _ in rows if c != 'All' and m == month) != amount:
            raise ValueError(f"Category sales failed reconciliation for {month}")
        if month == 'All' and sum(v for c, m, v, _ in rows if m != 'All' and c == cat) != amount:
            raise ValueError(f"Monthly sales failed reconciliation for {cat}")

    data = [dict(cat=c, month=m, sales=float(v), orders=n) for c, m, v, n in rows]
    output.write_text(json.dumps(data, indent=2) + '\n')
    print(f"{source[0]:,} purchase events | {source[1]:,.2f} sales | {source[2]:,} orders")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home() / "Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT / "data/sales.json")
    args = parser.parse_args()
    export(args.cache, args.output)
