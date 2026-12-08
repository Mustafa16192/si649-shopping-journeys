"""Export anonymous storewide funnel, first-cart paths and purchase-session pairs."""

import argparse
from collections import Counter
from itertools import combinations, product
import json
from pathlib import Path

import duckdb

from export_data import MONTHS, records

PATH_SQL = """
WITH anchors AS MATERIALIZED (
 SELECT user_id, min(ts) t FROM read_parquet(?) WHERE event_type='cart' GROUP BY user_id
), entry AS MATERIALIZED (
 SELECT a.user_id, a.t, min(e.product_id) pid,
 CASE WHEN count(e.category_code)=count(*) AND min(split_part(e.category_code,'.',1))=max(split_part(e.category_code,'.',1))
 THEN min(split_part(e.category_code,'.',1)) ELSE 'Unknown' END category
 FROM anchors a JOIN read_parquet(?) e ON a.user_id=e.user_id AND a.t=e.ts
 WHERE a.t + interval '7 days' <= timestamp '2020-05-01'
 GROUP BY a.user_id,a.t
 HAVING min(e.product_id)=max(e.product_id) AND bool_and(e.product_id IS NOT NULL AND e.event_type='cart')
), t AS (
 SELECT a.user_id,a.t,a.category, min(e.ts) FILTER (WHERE event_type='view' AND e.product_id=a.pid) v,
 min(e.ts) FILTER (WHERE event_type='view' AND e.product_id<>a.pid) o,
 min(e.ts) FILTER (WHERE event_type='cart') k,min(e.ts) FILTER (WHERE event_type='purchase') b,
 min(e.ts) FILTER (WHERE event_type='purchase' AND e.product_id=a.pid) s
 FROM entry a LEFT JOIN read_parquet(?) e ON a.user_id=e.user_id AND e.ts>a.t AND e.ts<a.t+interval '7 days'
 GROUP BY a.user_id,a.t,a.category
), paths AS (
 SELECT category,strftime(t,'%Y-%m') m,b IS NOT NULL buyer,s IS NOT NULL original,
 CASE WHEN least(v,o,k,b) IS NULL THEN 'none'
      WHEN coalesce((least(v,o,k,b)=v)::int,0)+coalesce((least(v,o,k,b)=o)::int,0)+coalesce((least(v,o,k,b)=k)::int,0)+coalesce((least(v,o,k,b)=b)::int,0)>1 THEN 'tie'
      WHEN least(v,o,k,b)=v THEN 'same' WHEN least(v,o,k,b)=o THEN 'other' WHEN least(v,o,k,b)=k THEN 'cart' ELSE 'buy' END path
 FROM t
)
SELECT category,m,path,count(*) n,count_if(buyer),count_if(original) FROM paths GROUP BY ALL
"""

SESSION_PROFILE_SQL = """
WITH purchase_session AS (
  SELECT user_id,session_id,count(*) n, min(product_id) <> max(product_id) multi_sku,
   min(category_code) <> max(category_code) multi_code,
   min(split_part(category_code,'.',1)) <> max(split_part(category_code,'.',1)) multi_dept,
   bool_or(category_code IS NULL) some_missing, bool_and(category_code IS NULL) all_missing,
   min(ts) first_t, max(ts) last_t
  FROM read_parquet(?) WHERE event_type='purchase' AND user_id IS NOT NULL AND session_id IS NOT NULL
  GROUP BY user_id,session_id
)
SELECT count(*) baskets, sum(n) valid_purchase_rows,count_if(n>1) multi_row, count_if(multi_sku) multi_sku,
 count_if(multi_sku AND multi_code) multi_named_code, count_if(multi_sku AND multi_dept) multi_named_dept,
 count_if(multi_sku AND first_t=last_t) multi_sku_one_second,
 count_if(multi_sku AND last_t-first_t>INTERVAL '1 day') multi_sku_span_day,
 count_if(some_missing) some_missing,count_if(all_missing) all_missing,
 count_if(date_trunc('month', first_t)<>date_trunc('month',last_t)) purchase_spans_month FROM purchase_session
"""

CATEGORY_SETS_SQL = """
WITH skus AS (
 SELECT user_id,session_id,product_id,min(ts) f,max(ts) l,
   CASE WHEN min(category_code)=max(category_code) THEN min(category_code) END cat
 FROM read_parquet(?) WHERE event_type='purchase' AND session_id IS NOT NULL AND user_id IS NOT NULL AND product_id IS NOT NULL
 GROUP BY user_id,session_id,product_id
), baskets AS (
 SELECT strftime(min(f),'%Y-%m') m, max(l)-min(f)<=interval '30 minutes' AS short_basket,
   list_sort(list_distinct(list(cat))) cats
 FROM skus GROUP BY user_id,session_id
)
SELECT m,short_basket,cats,count(*) n FROM baskets GROUP BY m,short_basket,cats
"""


def funnel(cache):
    with duckdb.connect(str(cache / "journeys-v1.duckdb"), read_only=True) as con:
        return records(
            con,
            """
            SELECT coalesce(month,'All') AS month, count(*) n,
                count_if(first_cart > start_time AND
                    (first_purchase IS NULL OR first_cart < first_purchase)) cart,
                count_if(first_cart > start_time AND first_cart < first_purchase) buy,
                round(avg(cart_seconds) FILTER (WHERE first_cart > start_time
                    AND first_cart < first_purchase) / 3600, 6) mean_cart_hours,
                round(avg(delay_seconds) FILTER (WHERE first_cart > start_time
                    AND first_cart < first_purchase) / 3600, 6) mean_purchase_hours
            FROM j_metrics WHERE category='All'
            GROUP BY GROUPING SETS ((month),()) ORDER BY month
        """,
        )


def path_cube(rows, months):
    """Roll up disjoint cells, retaining zeros for empty paths."""
    base = {}
    for cat, month, path, n, buy, same in rows:
        base[cat, month, path] = (n, buy or 0, same or 0)
    cats = sorted({key[0] for key in base})
    paths = ("same", "other", "buy", "cart", "tie", "none")
    counts = Counter()
    for (cat, month, path), values in base.items():
        for key in product((cat, "All"), (month, "All"), (path, "All")):
            for field, value in zip(("n", "buy", "same"), values):
                counts[key, field] += value
    return [
        dict(
            cat=c,
            month=m,
            path=p,
            **{k: counts[(c, m, p), k] for k in ("n", "buy", "same")},
        )
        for c, m, p in product(["All", *cats], ["All", *months], ["All", *paths])
    ]


def basket_rules(con, files):
    profile = records(con, SESSION_PROFILE_SQL, [files])[0]
    sets = con.execute(CATEGORY_SETS_SQL, [files]).fetchall()
    train = "discovery"
    periods = [train, "2020-03", "2020-04", "short-2020-03", "short-2020-04"]
    totals = Counter()
    singles = {s: Counter() for s in periods}
    pairs = {s: Counter() for s in periods}

    def strata(month, short):
        if month <= "2020-02":
            return [train]
        return [month, "short-" + month] if short else [month]

    for month, short, cats, weight in sets:
        for s in strata(month, short):
            totals[s] += weight
            for cat in cats:
                singles[s][cat] += weight
    # Apriori downward closure: both singletons must meet the discovery floor.
    frequent = {cat for cat, n in singles[train].items() if n >= 500}
    for month, short, cats, weight in sets:
        for pair in combinations(sorted(frequent.intersection(cats)), 2):
            for s in strata(month, short):
                pairs[s][pair] += weight
    result = []
    for (a, b), n in pairs[train].most_common():
        if n < 500:
            break
        stats = {}
        for s in periods:
            total, hits = totals[s], pairs[s][a, b]
            na, nb = singles[s][a], singles[s][b]
            stats[s] = dict(
                baskets=total,
                both=hits,
                antecedent=na,
                consequent=nb,
                support=hits / total,
                confidence=hits / na if na else 0,
                baseline=nb / total,
                lift=hits * total / (na * nb) if na and nb else 0,
            )
        replicated = all(v["both"] >= 100 and v["lift"] >= 1.5 for v in stats.values())
        result.append(dict(a=a, b=b, periods=stats, replicated=replicated))
    assert sum(totals[s] for s in periods[:3]) == profile["baskets"]
    result.sort(key=lambda r: (-r["periods"][train]["both"], r["a"], r["b"]))
    return dict(
        profile=profile, rules=[r for r in result if r["replicated"]], candidates=result
    )


def validate(bundle):
    paths = {(r["cat"], r["month"], r["path"]): r for r in bundle["paths"]}
    axes = [sorted({k[i] for k in paths if k[i] != "All"}) for i in range(3)]
    for key, row in paths.items():
        assert 0 <= row["same"] <= row["buy"] <= row["n"]
        for i, level in enumerate(key):
            if level == "All":
                children = [paths[key[:i] + (v,) + key[i + 1 :]] for v in axes[i]]
                for field in ("n", "buy", "same"):
                    assert sum(r[field] for r in children) == row[field]
    f = bundle["funnel"]
    all_months = next(r for r in f if r["month"] == "All")
    for field in ("n", "cart", "buy"):
        assert all_months[field] == sum(r[field] for r in f if r["month"] != "All")
    assert all(0 <= r["buy"] <= r["cart"] <= r["n"] for r in f)
    leading = sum(
        paths[c, m, "same"]["n"]
        > max(paths[c, m, p]["n"] for p in axes[2] if p != "same")
        for c in axes[0]
        if c != "Unknown"
        for m in axes[1]
    )
    return dict(
        qualifying_first_carts=paths["All", "All", "All"]["n"],
        same_leads_named_months=leading,
        named_department_months=len(axes[1]) * len(set(axes[0]) - {"Unknown"}),
        rollups_reconciled=True,
    )


def eda_details(profiles):
    data_dir = Path(__file__).parent / "eda/data"
    atlas = json.loads((data_dir / "eda.json").read_text())
    journey = json.loads((data_dir / "journeys.json").read_text())
    total_rows = sum(p["rows"] for p in profiles)
    events = Counter()
    quality = Counter()
    for p in profiles:
        events.update(p["event_types"])
        quality.update(p["quality"])
    assert sum(events.values()) == total_rows
    return dict(
        months=profiles,
        rows=total_rows,
        source_columns=9,
        event_counts=dict(events),
        quality=dict(quality),
        population=atlas["populationTotals"],
        flagged_dates=journey["meta"]["flaggedDates"],
        price_distribution=[
            dict(bin=atlas["priceLabels"][r["bin"]], n=r["n"])
            for r in atlas["priceBins"]
            if r["category"] == r["period"] == "All"
        ],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cache", type=Path, default=Path.home() / "Library/Caches/si649-eda"
    )
    parser.add_argument(
        "--output", type=Path, default=Path(__file__).parent / "data/store.json"
    )
    args = parser.parse_args()
    files = [str(args.cache / "events" / m.strftime("%Y-%b.parquet")) for m in MONTHS]
    profiles = [
        json.loads((args.cache / "profiles" / m.strftime("%Y-%b.json")).read_text())
        for m in MONTHS
    ]
    result = dict(funnel=funnel(args.cache), eda=eda_details(profiles))
    with duckdb.connect(
        config={
            "threads": 3,
            "memory_limit": "4GB",
            "preserve_insertion_order": "false",
        }
    ) as con:
        print("Computing first-cart paths", flush=True)
        result["paths"] = path_cube(
            con.execute(PATH_SQL, [files] * 3).fetchall(),
            [m.strftime("%Y-%m") for m in MONTHS],
        )
        print("Mining purchase-session pairs", flush=True)
        result["basket"] = basket_rules(con, files)
    result["qa"] = validate(result)
    pending = args.output.with_suffix(".tmp")
    pending.write_text(
        json.dumps(result, allow_nan=False, separators=(",", ":")) + "\n"
    )
    pending.replace(args.output)
    print(result["qa"])


if __name__ == "__main__":
    main()
