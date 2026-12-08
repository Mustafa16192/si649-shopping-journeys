"""Export full-period session outcomes for the whole store and each department."""
import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

import duckdb

from export_data import MONTHS, ROOT


def export(cache, output):
    files = [str(cache / "events" / month.strftime("%Y-%b.parquet")) for month in MONTHS]
    reference = json.loads((ROOT / "eda/data/eda.json").read_text())
    expected = {r["outcome"]: r["n"] for r in reference["sessionOutcomes"] if r["period"] == "All"}

    with TemporaryDirectory(dir=cache) as spill, duckdb.connect(config={
        "threads": 3, "memory_limit": "4GB", "temp_directory": spill,
        "max_temp_directory_size": "6GB",
        "preserve_insertion_order": False,
    }) as db:
        db.from_parquet(files).create_view("events")
        db.execute("""
            CREATE VIEW eligible AS
            SELECT coalesce(nullif(split_part(category_code, '.', 1), ''), 'Unknown') category,
                   user_id, session_id, event_type, ts
            FROM events
            WHERE ts IS NOT NULL AND user_id IS NOT NULL AND session_id IS NOT NULL
        """)
        outcomes = {"All": expected}
        # Process one department at a time to bound aggregate and spill size.
        for category in reference["categories"]:
            rows = db.execute("""
                WITH sessions AS (
                    SELECT user_id, session_id,
                           bool_or(event_type = 'view') AS viewed,
                           min(ts) FILTER (WHERE event_type = 'cart') AS first_cart,
                           min(ts) FILTER (WHERE event_type = 'purchase') AS first_purchase
                    FROM eligible WHERE category = ? GROUP BY user_id, session_id
                ), classified AS (
                    SELECT CASE
                        WHEN first_cart < first_purchase THEN 'Purchase after cart'
                        WHEN first_cart = first_purchase THEN 'Purchase/cart time tie'
                        WHEN first_purchase IS NOT NULL THEN 'Purchase without earlier cart'
                        WHEN first_cart IS NOT NULL THEN 'Cart without purchase'
                        WHEN viewed THEN 'View without cart or purchase'
                        ELSE 'Other events only' END AS outcome
                    FROM sessions
                )
                SELECT outcome, count(*) FROM classified GROUP BY outcome
            """, [category]).fetchall()
            if not rows:
                raise ValueError(f"No eligible sessions for {category}")
            counts = dict.fromkeys(expected, 0)
            counts.update(rows)
            outcomes[category] = counts
            print(f"{category}: {sum(counts.values()):,} sessions", flush=True)
    with NamedTemporaryFile(mode="w", dir=output.parent, delete=False) as tmp:
        json.dump(outcomes, tmp, indent=2)
        tmp.write("\n")
    Path(tmp.name).replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home() / "Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT / "data/session_outcomes.json")
    args = parser.parse_args()
    export(args.cache, args.output)
