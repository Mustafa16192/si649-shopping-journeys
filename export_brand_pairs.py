"""Export exact co-purchases of event-recorded (full category, brand) groups."""
import argparse
import json
from collections import Counter, defaultdict
from itertools import combinations, groupby
from operator import itemgetter
from pathlib import Path
from tempfile import TemporaryDirectory, NamedTemporaryFile

import duckdb

from export_data import MONTHS, ROOT, records


def export(cache, output):
    files = [str(cache / 'events' / month.strftime('%Y-%b.parquet')) for month in MONTHS]
    months = [month.strftime('%Y-%m') for month in MONTHS]
    with TemporaryDirectory(dir=cache) as work, duckdb.connect(
        str(Path(work) / 'work.db'), config={'threads': 1, 'memory_limit': '768MB',
                                             'preserve_insertion_order': False}
    ) as db:
        db.execute("""
            CREATE TABLE purchases AS SELECT user_id, session_id, product_id,
                nullif(trim(category_code),'') category, nullif(trim(brand),'') brand,
                date_trunc('month',ts)::DATE AS month
            FROM read_parquet(?) WHERE event_type='purchase'
        """, [files])
        if [r[0] for r in db.execute('SELECT DISTINCT month FROM purchases ORDER BY month').fetchall()] != MONTHS:
            raise ValueError('Unexpected purchase months')
        db.execute("""CREATE VIEW identified AS SELECT * FROM purchases
                      WHERE user_id IS NOT NULL AND session_id IS NOT NULL""")
        coverage = records(db, """
            SELECT (SELECT count(*) FROM purchases) AS purchaseEvents,
                   count(*) AS identifiedEvents,
                   count(*) FILTER (WHERE product_id IS NULL) AS missingProduct,
                   count(*) FILTER (WHERE category IS NULL) AS missingCategory,
                   count(*) FILTER (WHERE brand IS NULL) AS missingBrand,
                   count(*) FILTER (WHERE product_id IS NOT NULL AND category IS NOT NULL
                                    AND brand IS NOT NULL) AS labeledEvents
            FROM identified
        """)[0]
        categories = [r[0] for r in db.execute("""SELECT DISTINCT split_part(category,'.',1)
                          FROM identified WHERE category IS NOT NULL ORDER BY 1""").fetchall()]
        db.execute("""
            CREATE TABLE labels AS SELECT row_number() OVER (ORDER BY category,brand)::INT AS id,
                category,brand,split_part(category,'.',1) AS department
            FROM (SELECT DISTINCT category,brand FROM identified
                  WHERE product_id IS NOT NULL AND category IS NOT NULL AND brand IS NOT NULL)
        """)
        labels = {r.pop('id'): r for r in records(db, 'SELECT * FROM labels')}
        # A NULL group preserves baskets with no usable product for the storewide denominator.
        db.execute("""
            CREATE TABLE members AS SELECT DISTINCT user_id,session_id,id
            FROM identified LEFT JOIN labels USING(category,brand)
            WHERE product_id IS NOT NULL
            UNION SELECT DISTINCT user_id,session_id,NULL FROM identified WHERE product_id IS NULL
        """)
        db.execute("""
            CREATE TABLE labeled_items AS SELECT DISTINCT user_id,session_id,product_id,id
            FROM identified JOIN labels USING(category,brand) WHERE product_id IS NOT NULL
        """)
        db.execute("""
            CREATE TABLE conflicts AS SELECT DISTINCT user_id,session_id FROM (
                SELECT user_id,session_id,product_id FROM labeled_items
                GROUP BY ALL HAVING count(*) > 1)
        """)
        coverage['conflictedBaskets'] = db.execute('SELECT count(*) FROM conflicts').fetchone()[0]
        # A pair lacks a distinct-SKU witness precisely when both groups contain
        # only the same single SKU. Restrict this check to conflicted baskets.
        db.execute("""
            CREATE TABLE blocked AS WITH singleton_groups AS MATERIALIZED (
                SELECT user_id,session_id,id,min(product_id) AS sku
                FROM labeled_items JOIN conflicts USING(user_id,session_id)
                GROUP BY user_id,session_id,id HAVING count(*)=1)
            SELECT x.user_id,x.session_id,x.id AS a,y.id AS b FROM singleton_groups x
            JOIN singleton_groups y USING(user_id,session_id,sku) WHERE x.id<y.id
        """)
        blocked = defaultdict(set)
        for user, session, a, b in db.execute('SELECT * FROM blocked').fetchall():
            blocked[user, session].add((a, b))
        coverage['excludedPairBasketOccurrences'] = sum(map(len, blocked.values()))
        cursor = db.execute('SELECT user_id,session_id,id FROM members ORDER BY 1,2,3')
        rows = (row for batch in iter(lambda: cursor.fetchmany(32768), []) for row in batch)
        total = labeled = emitted = 0
        margins = Counter()
        pair_counts = defaultdict(int)
        shopper_counts = Counter()
        previous_user = None
        seen = set()
        for (user, session), basket in groupby(rows, itemgetter(0, 1)):
            if user != previous_user:
                seen.clear()
                previous_user = user
            ids = [i for _, _, i in basket if i is not None]
            total += 1
            labeled += bool(ids)
            margins.update(ids)
            emitted += len(ids) * (len(ids) - 1) // 2
            excluded = blocked.get((user, session), ())
            emitted -= len(excluded)
            for pair in combinations(ids, 2):
                if pair in excluded:
                    continue
                pair_counts[pair] += 1
                if pair not in seen:
                    shopper_counts[pair] += 1
                    seen.add(pair)
        if total != 5449934 or sum(pair_counts.values()) != emitted:
            raise ValueError('Basket or pair totals failed reconciliation')
        coverage['labeledBaskets'] = labeled
        scopes = ['All', *categories]
        pairs, cross, candidates = ({s: [] for s in scopes} for _ in range(3))
        selected = set()
        for a,b in sorted(pair_counts, key=lambda p: (-pair_counts[p], -shopper_counts[p], *p)):
            baskets, shoppers = pair_counts[a,b], shopper_counts[a,b]
            if not 1 <= shoppers <= baskets <= min(margins[a], margins[b]) <= total:
                raise ValueError(f'Invalid counts for {(a,b)}')
            if shoppers < 2:
                continue
            row = dict(a=str(a), b=str(b), baskets=baskets, shoppers=shoppers)
            modes = [pairs]
            if labels[a]['category'] != labels[b]['category']:
                modes.append(cross)
                if baskets * total > margins[a] * margins[b]:
                    modes.append(candidates)
            for scope in {'All', labels[a]['department'], labels[b]['department']}:
                for mode in modes:
                    if len(mode[scope]) < 20:
                        mode[scope].append(row)
                        selected.add((a,b))
        # Independently require an actual pair of distinct purchased SKUs for each winner.
        db.execute('CREATE TABLE winners(a INT,b INT)')
        db.executemany('INSERT INTO winners VALUES (?,?)', sorted(selected))
        checked = db.execute("""
            WITH multi AS (
                SELECT user_id,session_id FROM members WHERE id IS NOT NULL
                GROUP BY ALL HAVING count(*)>1
            ), items AS MATERIALIZED (
                SELECT i.* FROM labeled_items i JOIN multi USING(user_id,session_id)
            ), witnesses AS (
                SELECT DISTINCT w.a,w.b,x.user_id,x.session_id FROM winners w
                JOIN items x ON x.id=w.a JOIN items y ON y.id=w.b
                    AND x.user_id=y.user_id AND x.session_id=y.session_id
                    AND x.product_id<>y.product_id
            )
            SELECT a,b,count(*),count(DISTINCT user_id) FROM witnesses GROUP BY a,b
        """).fetchall()
        if {(a,b):(n,s) for a,b,n,s in checked} != {p:(pair_counts[p],shopper_counts[p]) for p in selected}:
            raise ValueError('Independent pair recount failed')
        unique_ids = sorted({i for p in selected for i in p})
        sql_margins = dict(db.execute('SELECT id,count(*) FROM members WHERE id IS NOT NULL GROUP BY id').fetchall())
        if sql_margins != margins:
            raise ValueError('Group basket recount failed')
        products = {str(i): dict(**labels[i], baskets=margins[i]) for i in unique_ids}
    payload = dict(months=months, baskets=total, categories=categories, coverage=coverage,
                   products=products, pairs=pairs, crossPairs=cross, candidatePairs=candidates)
    with NamedTemporaryFile(mode='w', dir=output.parent, delete=False) as tmp:
        json.dump(payload, tmp, indent=2)
        tmp.write('\n')
    Path(tmp.name).replace(output)
    print(f'Verified {len(selected)} published pairs across {total:,} baskets.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path.home() / 'Library/Caches/si649-eda')
    parser.add_argument('--output', type=Path, default=ROOT / 'data/brand_pairs.json')
    args = parser.parse_args()
    export(args.cache, args.output)
