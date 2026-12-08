"""Count first-cart shoppers and seven-day same-SKU buyers by department and cart price."""
import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

import duckdb

from export_data import MONTHS, ROOT, records


def export(cache, output):
    files = [str(cache / "events" / month.strftime("%Y-%b.parquet")) for month in MONTHS]
    with TemporaryDirectory(dir=cache) as work, duckdb.connect(
        str(Path(work) / "analysis.db"),
        config={"threads": 1, "memory_limit": "768MB", "preserve_insertion_order": False},
    ) as db:
        end = db.execute("""
            SELECT max(stats_max_value::TIMESTAMP) FROM parquet_metadata(?)
            WHERE path_in_schema='ts'
        """, [files]).fetchone()[0]
        # Cluster by shopper shard so each aggregation handles a bounded slice.
        db.execute("""
            CREATE TABLE carts AS
            SELECT hash(user_id)%16 shard, user_id, coalesce(nullif(split_part(trim(category_code), '.', 1), ''), 'Unknown') category,
                   ts, product_id, price
            FROM read_parquet(?) WHERE event_type='cart' AND user_id IS NOT NULL
              AND ts IS NOT NULL
            ORDER BY shard
        """, [files])
        db.execute("""
            CREATE TABLE purchases AS
            SELECT hash(user_id)%16 shard, user_id, product_id, ts
            FROM read_parquet(?) WHERE event_type='purchase' AND user_id IS NOT NULL
              AND product_id IS NOT NULL AND ts IS NOT NULL ORDER BY shard
        """, [files])
        db.execute("""
            CREATE MACRO price_band(p) AS CASE WHEN p<50 THEN 0 WHEN p<100 THEN 1
                WHEN p<200 THEN 2 WHEN p<400 THEN 3 WHEN p<800 THEN 4 ELSE 5 END
        """)
        db.execute("CREATE TABLE counts(category VARCHAR, band INTEGER, shoppers BIGINT, buyers BIGINT, any_buyers BIGINT)")
        for shard in range(16):
            db.execute("""
                INSERT INTO counts
                WITH local_carts AS MATERIALIZED (SELECT * FROM carts WHERE shard=?),
                first_cart AS (
                    SELECT user_id,category,min(ts) ts FROM local_carts GROUP BY user_id,category
                    HAVING min(ts) + INTERVAL '7 days' <= ?
                ), anchors AS (
                    SELECT user_id,category,ts,min(product_id) product_id,price_band(min(price)) band
                    FROM local_carts JOIN first_cart USING(user_id,category,ts)
                    GROUP BY user_id,category,ts
                    HAVING count(product_id)=count(*) AND min(product_id)=max(product_id)
                       AND count(price)=count(*) AND min(price)=max(price)
                       AND isfinite(min(price)) AND min(price)>=0
                )
                SELECT category,band,count(*),
                       count(*) FILTER (WHERE p.ts <= a.ts + INTERVAL '7 days'),
                       count(*) FILTER (WHERE q.ts <= a.ts + INTERVAL '7 days')
                FROM anchors a ASOF LEFT JOIN (SELECT * FROM purchases WHERE shard=?) p
                  ON a.user_id=p.user_id AND a.product_id=p.product_id AND a.ts<p.ts
                ASOF LEFT JOIN (SELECT * FROM purchases WHERE shard=?) q
                  ON a.user_id=q.user_id AND a.ts<q.ts
                GROUP BY category,band
            """, [shard, end, shard, shard])

        rows = records(db, """
            WITH grid AS (
                SELECT category,band FROM (SELECT DISTINCT category FROM carts)
                CROSS JOIN range(6) AS bands(band)
            )
            SELECT category,band,coalesce(sum(shoppers),0)::BIGINT shoppers,
                   coalesce(sum(buyers),0)::BIGINT buyers,
                   coalesce(sum(any_buyers),0)::BIGINT any_buyers
            FROM grid LEFT JOIN counts USING(category,band) GROUP BY category,band
            ORDER BY category,band
        """)
        if not rows or any(not 0 <= r["buyers"] <= r["any_buyers"] <= r["shoppers"] for r in rows):
            raise ValueError("Invalid price-band counts")

        # Independently rank electronics carts, then test for any matching purchase in the window.
        electronics = records(db, """
            WITH first_rows AS (
                SELECT * FROM carts WHERE category='electronics'
                QUALIFY dense_rank() OVER (PARTITION BY user_id ORDER BY ts)=1
            ), anchors AS (
                SELECT user_id,min(ts) t,min(product_id) sku,min(price) price FROM first_rows
                GROUP BY user_id HAVING min(ts)+INTERVAL '7 days' <= ?
                  AND count(DISTINCT product_id)=1 AND count(DISTINCT price)=1
                  AND bool_and(product_id IS NOT NULL AND price IS NOT NULL AND isfinite(price) AND price>=0)
            ), outcomes AS (
                SELECT price,EXISTS (SELECT 1 FROM purchases p WHERE p.user_id=a.user_id
                    AND p.product_id=a.sku AND p.ts>a.t AND p.ts<=a.t+INTERVAL '7 days') bought
                FROM anchors a
            )
            SELECT price_band(price) band,count(*) shoppers,count(*) FILTER (WHERE bought) buyers
            FROM outcomes GROUP BY band ORDER BY band
        """, [end])
        exported = [{k: r[k] for k in ("band", "shoppers", "buyers")} for r in rows
                    if r["category"] == "electronics" and r["shoppers"]]
        if not exported or electronics != exported:
            raise ValueError("Independent electronics recount disagrees")
    with NamedTemporaryFile("w", dir=output.parent, delete=False) as tmp:
        json.dump(rows, tmp, indent=2)
        tmp.write("\n")
    Path(tmp.name).replace(output)
    print(f"{len(rows)} rows through {end}. Verified electronics: {electronics}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home() / "Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT / "data/department_prices.json")
    args = parser.parse_args()
    export(args.cache, args.output)
