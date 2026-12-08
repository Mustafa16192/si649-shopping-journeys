"""Export aggregate seven-day journeys anchored to each shopper's first observed view."""
import argparse
import json
from pathlib import Path

import duckdb

from export_data import MONTHS, ROOT, records


def export(cache, output):
    files = [str(cache / "events" / month.strftime("%Y-%b.parquet")) for month in MONTHS]
    rows = []
    with duckdb.connect() as db:
        db.execute("SET threads=4")
        db.from_parquet(files).create_view("events")
        db.execute("""
            CREATE TEMP TABLE starts AS SELECT user_id,min(ts) t FROM events
            WHERE user_id IS NOT NULL AND event_type='view' GROUP BY user_id
        """)
        for i, month in enumerate(MONTHS):
            db.from_parquet(files[i:i+2]).create_view("window_events", replace=True)
            db.from_parquet(files[i]).create_view("entry_events", replace=True)
            db.execute("""
                CREATE OR REPLACE TEMP TABLE anchors AS
                SELECT s.user_id,s.t,min(product_id) pid,
                    CASE WHEN count(category_code)=count(*) AND
                        min(split_part(category_code,'.',1))=max(split_part(category_code,'.',1))
                        THEN min(split_part(category_code,'.',1)) ELSE 'Unknown' END category
                FROM starts s JOIN entry_events e ON s.user_id=e.user_id AND e.ts=s.t
                WHERE date_trunc('month',s.t)=? AND s.t+interval '7 days' <= timestamp '2020-05-01'
                GROUP BY s.user_id,s.t
                HAVING bool_and(event_type='view' AND product_id IS NOT NULL) AND min(product_id)=max(product_id)
            """, [month])
            db.execute("""
                CREATE OR REPLACE TEMP TABLE actions AS
                SELECT a.user_id,e.ts,e.product_id,e.event_type FROM anchors a JOIN window_events e
                ON a.user_id=e.user_id AND e.ts>a.t AND e.ts<a.t+interval '7 days'
                WHERE e.event_type IN ('cart','purchase')
            """)
            batch = records(db, """
                WITH times AS (
                    SELECT a.user_id,a.category,a.pid,min(ts) FILTER(WHERE event_type='cart') c,
                        min(ts) FILTER(WHERE event_type='purchase') b,
                        count_if(event_type='purchase' AND product_id=pid)>0 original,
                        count_if(event_type='purchase' AND product_id IS NULL)>0 unidentified
                    FROM anchors a LEFT JOIN actions USING(user_id) GROUP BY a.user_id,a.category,a.pid
                ), paths AS (
                    SELECT t.user_id,category,
                        CASE WHEN c IS NULL OR b<c THEN 'noCart' WHEN b=c THEN 'tie'
                        WHEN count_if(ts=c AND event_type='cart' AND product_id=pid)>0 AND
                            count_if(ts=c AND event_type='cart' AND product_id IS DISTINCT FROM pid)=0 THEN 'sameCart'
                        WHEN count_if(ts=c AND event_type='cart' AND (product_id=pid OR product_id IS NULL))=0
                            THEN 'otherCart' ELSE 'mixedCart' END cart,
                        CASE WHEN c IS NULL OR b<=c THEN 'bypass'
                            WHEN count_if(event_type='cart' AND ts>c AND (b IS NULL OR ts<b))>0
                            THEN 'again' ELSE 'noMore' END again,
                        CASE WHEN b IS NULL THEN 'none' WHEN original THEN 'original'
                            WHEN unidentified THEN 'unknownBuy' ELSE 'other' END outcome
                    FROM times t LEFT JOIN actions USING(user_id)
                    GROUP BY t.user_id,category,c,b,original,unidentified
                ) SELECT category,cart,again,outcome,count(*) n FROM paths GROUP BY ALL ORDER BY ALL
            """)
            assert sum(r["n"] for r in batch) == db.execute("SELECT count(*) FROM anchors").fetchone()[0]
            rows.extend(dict(month=month.strftime("%Y-%m"), **r) for r in batch)
            print(month, sum(r["n"] for r in batch), flush=True)
    tmp = output.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"rows": rows}, separators=(",", ":"))+"\n")
    tmp.replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home()/"Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT/"data/full_flow.json")
    args = parser.parse_args()
    export(args.cache, args.output)
