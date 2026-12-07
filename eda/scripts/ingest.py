"""Download every author-listed month and retain a typed, private event cache.

No row sampling, deduplication, or source-record deletion is performed.
Run with the analysis environment described in ../README.md.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import shutil
import time

import duckdb
import requests

MONTHS = ['2019-Oct', '2019-Nov', '2019-Dec', '2020-Jan', '2020-Feb', '2020-Mar', '2020-Apr']
CACHE = Path.home() / 'Library/Caches/si649-eda'
SOURCE = 'https://data.rees46.com/datasets/marketplace/'


def quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def disk_guard(path):
    if shutil.disk_usage(path).free < 12 * 1024**3:
        raise RuntimeError('Stopped before exhausting disk space. Existing files were preserved.')


def ingest(month, cache=CACHE):
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    for directory in ['downloads', 'events', 'profiles', 'tmp']:
        (cache / directory).mkdir(exist_ok=True)
    target = cache / 'events' / (month + '.parquet')
    marker = cache / 'profiles' / (month + '.json')
    if marker.exists() and target.exists():
        print(month + ': complete cache already exists.', flush=True)
        return
    disk_guard(cache)
    url = SOURCE + month + '.csv.gz'
    archive = cache / 'downloads' / (month + '.csv.gz')
    partial = archive.with_suffix('.gz.partial')
    headers = requests.head(url, timeout=60).headers
    expected = int(headers['Content-Length'])
    digest = hashlib.sha256()
    start = time.monotonic()
    if not archive.exists():
        existing = partial.stat().st_size if partial.exists() else 0
        if existing > expected:
            raise RuntimeError('Oversized partial archive retained for inspection: ' + str(partial))
        if existing:
            with partial.open('rb') as f:
                for block in iter(lambda: f.read(8 * 1024**2), b''):
                    digest.update(block)
        if existing < expected:
            with requests.get(url, headers={'Range': f'bytes={existing}-'} if existing else {},
                              stream=True, timeout=(30, 180)) as response:
                response.raise_for_status()
                if existing and response.status_code != 206:
                    raise RuntimeError('Server did not honor resume. Partial file preserved.')
                total = existing
                last = 0
                with partial.open('ab') as f:
                    for block in response.iter_content(8 * 1024**2):
                        f.write(block)
                        digest.update(block)
                        total += len(block)
                        if time.monotonic() - last > 25:
                            disk_guard(cache)
                            print(f'{month}: download {100*total/expected:.0f}% ({total/1024**3:.2f} GiB)', flush=True)
                            last = time.monotonic()
            if total != expected:
                raise RuntimeError('Incomplete source download: ' + month)
        partial.replace(archive)
    else:
        if archive.stat().st_size != expected:
            raise RuntimeError('Existing source has unexpected byte length: ' + month)
        with archive.open('rb') as f:
            for block in iter(lambda: f.read(8 * 1024**2), b''):
                digest.update(block)
    print(month + ': converting all source rows to typed Parquet.', flush=True)
    con = duckdb.connect()
    con.execute("SET memory_limit='2GB'; SET threads=2; SET preserve_insertion_order=false; SET TimeZone='UTC'")
    temp = cache / 'tmp' / month
    temp.mkdir(exist_ok=True)
    con.execute('SET temp_directory=' + quote(temp))
    con.execute("SET max_temp_directory_size='8GB'")
    con.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({quote(archive)}, all_varchar=true, header=true)")
    columns = [row[0] for row in con.execute('DESCRIBE raw').fetchall()]
    required = ['event_time', 'event_type', 'product_id', 'category_id', 'category_code', 'brand', 'price', 'user_id', 'user_session']
    if columns != required:
        raise RuntimeError('Unexpected source schema: ' + repr(columns))
    part = target.with_suffix('.parquet.partial')
    con.execute(f"""COPY (
        SELECT try_strptime(event_time, '%Y-%m-%d %H:%M:%S UTC') AS ts,
               nullif(trim(event_type),'') AS event_type,
               try_cast(product_id AS BIGINT) AS product_id,
               try_cast(category_id AS BIGINT) AS category_id,
               nullif(trim(category_code),'') AS category_code,
               nullif(trim(brand),'') AS brand,
               try_cast(price AS DOUBLE) AS price,
               try_cast(user_id AS BIGINT) AS user_id,
               nullif(trim(user_session),'') AS session_id,
               (event_time IS NOT NULL AND try_strptime(event_time, '%Y-%m-%d %H:%M:%S UTC') IS NULL) AS invalid_time,
               (price IS NOT NULL AND try_cast(price AS DOUBLE) IS NULL) AS invalid_price,
               (product_id IS NOT NULL AND try_cast(product_id AS BIGINT) IS NULL) AS invalid_product,
               (category_id IS NOT NULL AND try_cast(category_id AS BIGINT) IS NULL) AS invalid_category_id,
               (user_id IS NOT NULL AND try_cast(user_id AS BIGINT) IS NULL) AS invalid_user
        FROM raw
    ) TO {quote(part)} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 200000)""")
    part.replace(target)
    con.execute(f'CREATE VIEW events AS SELECT * FROM read_parquet({quote(target)})')
    fields = ['ts', 'event_type', 'product_id', 'category_id', 'category_code', 'brand', 'price', 'user_id', 'session_id']
    row = con.execute('SELECT count(*) n, min(ts)::VARCHAR first_time, max(ts)::VARCHAR last_time, ' +
                      ','.join(f'count(*) FILTER (WHERE {x} IS NULL) AS missing_{x}' for x in fields) +
                      ', count(*) FILTER (WHERE price<0) negative_prices, count(*) FILTER (WHERE price=0) zero_prices, '
                      'sum(invalid_time::BIGINT) invalid_time, sum(invalid_price::BIGINT) invalid_price, '
                      'sum(invalid_product::BIGINT+invalid_category_id::BIGINT+invalid_user::BIGINT) invalid_id_cells FROM events').fetchdf().iloc[0].to_dict()
    profile = {'month': month, 'source_url': url, 'source_bytes': expected,
               'source_sha256': digest.hexdigest(), 'last_modified': headers.get('Last-Modified'),
               'sampling': 'None; every row in the complete monthly source',
               'seconds': round(time.monotonic() - start),
               'rows': int(row.pop('n')), 'first_time': row.pop('first_time'), 'last_time': row.pop('last_time'),
               'quality': {key: int(value) for key, value in row.items()},
               'event_types': dict(con.execute('SELECT event_type,count(*) FROM events GROUP BY 1').fetchall())}
    con.close()
    marker.write_text(json.dumps(profile, indent=2) + '\n')
    print(f'{month}: COMPLETE {profile["rows"]:,} events, {profile["seconds"]} seconds.', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=CACHE)
    parser.add_argument('--months', nargs='+', choices=MONTHS, default=MONTHS)
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        list(pool.map(lambda month: ingest(month, args.cache), args.months))
