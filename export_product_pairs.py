"""Export the most frequent distinct product pairs in seven months of purchase baskets."""
import argparse
import json
from pathlib import Path

import duckdb

from export_data import MONTHS, ROOT, records


def export(cache, output):
    months = [date.strftime("%Y-%m") for date in MONTHS]
    files = [str(cache / "events" / date.strftime("%Y-%b.parquet")) for date in MONTHS]
    with duckdb.connect() as db:
        db.execute("SET threads=4")
        db.execute("SET memory_limit='4GB'")
        db.execute("""
            CREATE TEMP TABLE purchases AS
            SELECT user_id, session_id, product_id, nullif(trim(category_code),'') category,
                   nullif(trim(brand),'') brand, strftime(ts,'%Y-%m') AS month
            FROM read_parquet(?) WHERE event_type='purchase'
              AND user_id IS NOT NULL AND session_id IS NOT NULL
        """, [files])
        actual = [row[0] for row in db.execute("SELECT DISTINCT month FROM purchases ORDER BY month").fetchall()]
        if actual != months:
            raise ValueError(f"Unexpected purchase months: {actual}")
        total = db.execute("SELECT count(DISTINCT (user_id,session_id)) FROM purchases").fetchone()[0]
        db.execute("""
            CREATE TEMP TABLE items AS SELECT DISTINCT user_id,session_id,product_id FROM purchases
            WHERE product_id IS NOT NULL
        """)
        db.execute("""
            CREATE TEMP TABLE products AS
            WITH labels AS (
              SELECT product_id,category,brand,count(*) observations FROM purchases
              WHERE product_id IS NOT NULL GROUP BY product_id,category,brand
              QUALIFY row_number() OVER (PARTITION BY product_id ORDER BY category IS NULL,
                  observations DESC, brand IS NULL,category,brand)=1
            )
            SELECT l.*,coalesce(split_part(category,'.',1),'Unknown') department,
                   i.baskets FROM labels l JOIN
              (SELECT product_id,count(*) baskets FROM items GROUP BY product_id) i USING(product_id)
        """)
        db.execute("""
            CREATE TEMP TABLE pairs AS
            WITH multi AS (SELECT user_id,session_id FROM items GROUP BY ALL HAVING count(*)>1),
            members AS MATERIALIZED (SELECT i.* FROM items i JOIN multi USING(user_id,session_id))
            SELECT a.product_id a,b.product_id b,count(*) baskets,count(DISTINCT a.user_id) shoppers
            FROM members a JOIN members b USING(user_id,session_id)
            WHERE a.product_id<b.product_id GROUP BY 1,2 HAVING count(DISTINCT a.user_id)>=2
        """)
        categories = [row[0] for row in db.execute("SELECT DISTINCT department FROM products ORDER BY 1").fetchall()]
        eligible_categories = {row[0] for row in db.execute("""SELECT DISTINCT
            coalesce(split_part(category,'.',1),'Unknown') FROM purchases""").fetchall()}
        categories = sorted(set(categories) | eligible_categories)
        rows = records(db, """
            WITH scoped AS (
              SELECT p.*,unnest(list_distinct(['All',x.department,y.department])) AS scope
              FROM pairs p JOIN products x ON p.a=x.product_id JOIN products y ON p.b=y.product_id
            )
            SELECT scope,a,b,baskets,shoppers FROM scoped
            QUALIFY row_number() OVER(PARTITION BY scope ORDER BY baskets DESC,shoppers DESC,a,b)<=20
            ORDER BY scope,baskets DESC,shoppers DESC,a,b
        """)
        ids = sorted({r[k] for r in rows for k in ('a','b')})
        products = {str(r.pop('product_id')): r for r in records(db, """
            SELECT product_id,category,brand,department,baskets FROM products
            WHERE product_id IN (SELECT unnest(?)) ORDER BY product_id
        """, [ids])}
    by_scope = {key: [] for key in ['All', *categories]}
    for row in rows:
        scope = row.pop('scope')
        a,b = str(row['a']),str(row['b'])
        if not 2 <= row['shoppers'] <= row['baskets'] <= min(products[a]['baskets'],products[b]['baskets']) <= total:
            raise ValueError(f"Invalid pair counts: {row}")
        by_scope[scope].append(dict(a=a,b=b,baskets=row['baskets'],shoppers=row['shoppers']))
    output.write_text(json.dumps(dict(months=months,baskets=total,categories=categories,
                                      products=products,pairs=by_scope),indent=2)+'\n')
    print(total, 'purchase baskets;', {k:len(v) for k,v in by_scope.items()})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=Path.home() / 'Library/Caches/si649-eda')
    parser.add_argument('--output',type=Path,default=ROOT / 'data/product_pairs.json')
    args = parser.parse_args()
    export(args.cache,args.output)
