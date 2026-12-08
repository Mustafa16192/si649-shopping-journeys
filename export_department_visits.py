"""Count sessions touching each department, attributed to the session's storewide start month."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from export_data import MONTHS, ROOT


def export(cache, output):
    with TemporaryDirectory(dir=cache) as spill, duckdb.connect(config={
        "threads": 4, "memory_limit": "4GB", "temp_directory": spill,
        "preserve_insertion_order": False,
    }) as db:
        db.execute("ATTACH ? AS eda (READ_ONLY)", [str(cache / "eda.duckdb")])
        db.execute("""CREATE TEMP TABLE spanning AS
            SELECT user_id, session_id, month FROM eda.sessions
            WHERE date_trunc('month', start_time) <> date_trunc('month', end_time)""")
        db.execute("""CREATE TEMP TABLE partials(
            cat VARCHAR, month VARCHAR, n BIGINT, purchased BIGINT)""")
        db.execute("""CREATE TEMP TABLE boundary(
            user_id BIGINT, session_id VARCHAR, cat VARCHAR, month VARCHAR, bought BOOLEAN)""")
        for month in MONTHS:
            db.execute("""CREATE OR REPLACE TEMP TABLE touched AS
                SELECT user_id, session_id,
                       coalesce(nullif(split_part(trim(category_code), '.', 1), ''), 'Unknown') cat,
                       bool_or(event_type='purchase') bought
                FROM read_parquet(?) WHERE user_id IS NOT NULL AND session_id IS NOT NULL
                GROUP BY ALL""", [str(cache / "events" / month.strftime("%Y-%b.parquet"))])
            db.execute("""INSERT INTO partials
                SELECT cat, ?, count(*), count_if(bought)
                FROM touched ANTI JOIN spanning USING (user_id, session_id) GROUP BY cat""",
                       [month.strftime("%Y-%m")])
            db.execute("""INSERT INTO boundary SELECT user_id, session_id, cat, month, bought
                FROM touched JOIN spanning USING (user_id, session_id)""")
            print(month, flush=True)
        rows = db.execute("""WITH dedup AS (
                SELECT user_id, session_id, cat, month, bool_or(bought) bought FROM boundary GROUP BY ALL
            ), pieces AS (
                SELECT * FROM partials UNION ALL
                SELECT cat, month, count(*), count_if(bought) FROM dedup GROUP BY cat, month
            ) SELECT cat, month, sum(n)::BIGINT, sum(purchased)::BIGINT
            FROM pieces GROUP BY cat, month ORDER BY cat, month""").fetchall()
    reference = json.loads((ROOT / "data/session_outcomes.json").read_text())
    for cat, outcomes in reference.items():
        if cat == "All":
            continue
        scoped = [r for r in rows if r[0] == cat]
        if (sum(r[2] for r in scoped) != sum(outcomes.values()) or
                sum(r[3] for r in scoped) != sum(n for key,n in outcomes.items() if key.startswith("Purchase"))):
            raise ValueError(f"Visit counts failed reconciliation for {cat}")
    output.write_text(json.dumps([dict(cat=c,month=m,n=n,purchased=p) for c,m,n,p in rows], indent=2)+"\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home()/"Library/Caches/si649-eda")
    parser.add_argument("--output", type=Path, default=ROOT/"data/department_visits.json")
    args = parser.parse_args()
    export(args.cache, args.output)
