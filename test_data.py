"""Check published counts, cohort identities and a month-boundary regression."""
import json
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from export_data import cart_paths

ROOT = Path(__file__).resolve().parent


def check_calendar_boundary():
    with TemporaryDirectory() as tmp, duckdb.connect() as con:
        con.execute("CREATE TABLE input(user_id INTEGER, category_code VARCHAR, ts TIMESTAMP, product_id INTEGER, event_type VARCHAR)")
        con.executemany("INSERT INTO input VALUES (?,?,?,?,?)", [
            (1, "furniture.bed", "2019-10-31 23:59:59", 10, "cart"),
            (1, "furniture.bed", "2019-11-01 00:00:00", 10, "view"),
            (1, "furniture.bed", "2019-11-01 12:00:00", 10, "purchase"),
            (2, "electronics", "2019-10-31 12:00:00", 22, "cart"),
            (2, "electronics", "2019-11-07 12:00:00", 22, "purchase"),
            (3, "electronics", "2019-11-01 12:00:00", 32, "cart"),
            (3, "electronics", "2019-11-01 12:00:00", 33, "cart"),
            (4, "electronics", "2019-11-05 12:00:00", 42, "cart"),
            (4, "electronics", "2019-11-05 12:01:00", 42, "view"),
            (4, "furniture", "2019-11-05 12:01:00", 43, "view"),
            (4, "furniture", "2019-11-05 12:50:00", 43, "purchase"),
            (5, "furniture", "2019-11-28 01:00:00", 50, "cart"),
        ])
        files = []
        for month in [date(2019, 10, 1), date(2019, 11, 1)]:
            path = Path(tmp) / month.strftime("%Y-%b.parquet")
            con.sql("SELECT * FROM input WHERE date_trunc('month',ts)=?", params=[month]).write_parquet(str(path))
            files.append((month, path))
        coverage, rows = cart_paths(con, files, date(2019, 12, 1))
    r = {(v["period"], v["category"], v["path"]): v for v in rows}
    assert r["2019-10", "furniture", "Viewed carted item"]["same_buyers"] == 1
    assert r["2019-10", "electronics", "No later event"]["buyers"] == 0
    assert r["2019-11", "electronics", "Tied actions"]["buyers"] == 1
    assert r["2019-11", "electronics", "Tied actions"]["same_buyers"] == 0
    assert r["All", "electronics", "All"]["n"] == 2
    assert next(x["eligible"] for x in coverage if x["category"] == "furniture") == 1


def check_published():
    data = json.loads((ROOT / "data/aggregates.json").read_text())
    rows = data["rows"]
    for r in rows:
        assert 0 <= r["same_buyers"] <= r["buyers"] <= r["n"]
        assert r["median_next"] is None or 0 < r["median_next"] < 168
        if r["path"] == "All":
            branches = [s for s in rows if s["category"] == r["category"] and s["period"] == r["period"] and s["path"] != "All"]
            for key in ("n", "buyers", "same_buyers"):
                assert r[key] == sum(s[key] for s in branches)
        if r["period"] == "All":
            months = [s for s in rows if s["category"] == r["category"] and s["path"] == r["path"] and s["period"] != "All"]
            for key in ("n", "buyers", "same_buyers"):
                assert r[key] == sum(s[key] for s in months)
    for f in data["funnel"]:
        assert f["viewers"] >= f["carted"] >= f["bought"] > 0
        assert 0 < f["mean_cart"] < f["mean_purchase"] < 168
        assert 0 < f["median_purchase_seconds"] < 168 * 3600
        medians = {"electronics": 473, "furniture": 575}
        if f["category"] in medians:
            assert f["median_purchase_seconds"] == medians[f["category"]]
    categories = {r["category"] for r in data["coverage"]}
    assert len(categories) == 14 and "Unknown" in categories
    assert categories == {r["category"] for r in rows} == {r["category"] for r in data["funnel"]}
    keys = {(r["category"], r["path"]): r for r in rows if r["period"] == "All"}
    audited = {"furniture": (231597, 114221, 127172, 43631, 25462), "electronics": (967958, 503576, 476278, 169660, 104160)}
    for cat, totals in audited.items():
        base = keys[cat, "All"]
        branch = keys[cat, "Viewed carted item"]
        assert (base["n"], base["buyers"], branch["n"], branch["buyers"], branch["same_buyers"]) == totals


if __name__ == "__main__":
    check_calendar_boundary()
    check_published()
    print("Validated all recorded departments, every branch and month, and the cross-month calendar fixture.")
