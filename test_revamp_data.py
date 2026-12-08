"""Boundary cases for the storewide cohort and its published handoff."""

import json
from pathlib import Path
import tempfile
import unittest

import duckdb

from revamp_data import PATH_SQL, validate


class StoreDataTests(unittest.TestCase):
    def test_one_anchor_ties_and_followup(self):
        with tempfile.TemporaryDirectory() as tmp, duckdb.connect() as con:
            file = str(Path(tmp) / "events.parquet")
            con.execute("""
                CREATE TABLE events AS SELECT * FROM (VALUES
                (1, TIMESTAMP '2019-10-31', 10, 'a.one', 'cart'),
                (1, TIMESTAMP '2019-11-01', 10, 'a.one', 'view'),
                (1, TIMESTAMP '2019-11-01', 20, 'b.two', 'cart'),
                (1, TIMESTAMP '2019-11-02', 10, 'a.one', 'purchase'),
                (2, TIMESTAMP '2019-10-31', 10, NULL, 'cart'),
                (2, TIMESTAMP '2019-11-07', 10, NULL, 'purchase'),
                (3, TIMESTAMP '2020-04-29', 10, 'a.one', 'cart'),
                (4, TIMESTAMP '2019-10-31', 10, 'a.one', 'cart'),
                (4, TIMESTAMP '2019-10-31', 20, 'b.two', 'cart')
                ) AS e(user_id,ts,product_id,category_code,event_type)
            """)
            con.execute("COPY events TO ? (FORMAT PARQUET)", [file])
            rows = con.execute(PATH_SQL, [file] * 3).fetchall()
            self.assertCountEqual(
                rows,
                [
                    ("a", "2019-10", "tie", 1, 1, 1),
                    ("Unknown", "2019-10", "none", 1, 0, 0),
                ],
            )

    def test_export(self):
        data = json.loads((Path(__file__).parent / "data/store.json").read_text())
        self.assertEqual(validate(data), data["qa"])
        self.assertEqual(data["qa"]["qualifying_first_carts"], 3353169)
        self.assertEqual(data["qa"]["same_leads_named_months"], 91)
        self.assertEqual(data["basket"]["profile"]["baskets"], 5449934)
        pair = next(
            r
            for r in data["basket"]["rules"]
            if r["a"] == "appliances.kitchen.hob" and "oven" in r["b"]
        )
        april = pair["periods"]["2020-04"]
        self.assertEqual(april["both"], 172)
        self.assertAlmostEqual(april["confidence"] * 100, 14.4, places=1)


if __name__ == "__main__":
    unittest.main()
