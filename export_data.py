"""Export public aggregates from the previously validated, private cohort database."""
from __future__ import annotations
import argparse
import csv
import json
from pathlib import Path
import duckdb

ROOT = Path(__file__).parent
EVIDENCE = ROOT.parent / 'story-evidence' / 'results'
DEFAULT_DB = Path('/Users/mustafa/Library/Caches/si649-narrative-evidence/analysis.duckdb')


def bucket(seconds: int, width: int) -> int:
    """Right-closed intervals: (0,width], (width,2*width], ... ."""
    if seconds <= 0:
        raise ValueError('Purchase must follow anchor.')
    return (seconds - 1) // width


def validate(data):
    assert len(data['categories']) == 5
    for c in data['categories']:
        assert c['initial'] + c['later'] == c['buyers']
        assert 0 < c['buyers'] <= c['viewers']
        assert len(c['hours']) == 168 and len(c['minutes']) == 60
        assert all(isinstance(n, int) and n >= 0 for n in c['hours'] + c['minutes'])
        assert sum(c['hours']) == c['buyers']
        assert sum(c['minutes']) == c['hours'][0]
        assert len(c['cumulative']) == 169 and c['cumulative'][0] == 0
        assert c['cumulative'][-1] == c['buyers']
        assert all(a <= b for a, b in zip(c['cumulative'], c['cumulative'][1:]))
        assert c['cumulative'][24] == c['buyers24']
        assert 0 < c['medianHours'] <= c['meanHours'] <= 168
    text = json.dumps(data)
    assert 'user_id' not in text and 'session_id' not in text


def export(database):
    con = duckdb.connect(str(database), read_only=True)
    con.execute("SET memory_limit='512MB'")
    con.execute('SET threads=2')
    print('Reading cached cohorts; source events are not reprocessed.', flush=True)
    bins = con.sql('''SELECT category,
        CAST(floor((first_purchase-start_ts-1)/3600.0) AS INTEGER) AS hour_bin,
        count(*) AS n FROM eligible WHERE first_purchase IS NOT NULL
        GROUP BY category, hour_bin''').fetchall()
    minutes = con.sql('''SELECT category,
        CAST(floor((first_purchase-start_ts-1)/60.0) AS INTEGER) AS minute_bin,
        count(*) AS n FROM eligible WHERE first_purchase-start_ts BETWEEN 1 AND 3600
        GROUP BY category, minute_bin''').fetchall()
    actual = con.sql('''SELECT category,count(*) AS viewers,count(initial_purchase) AS initial,
        count(first_purchase) AS buyers,avg((first_purchase-start_ts)/3600.0) AS mean_hours,
        median((first_purchase-start_ts)/3600.0) AS median_hours
        FROM eligible GROUP BY category''').fetchall()
    actual = {r[0]: r[1:] for r in actual}
    con.close()
    with (EVIDENCE / 'category_summary.csv').open() as f:
        summary = list(csv.DictReader(f))
    quality = json.loads((EVIDENCE / 'quality.json').read_text())
    result = {'version': 1, 'source': 'REES46 / Kaggle', 'period': 'October–November 2019',
              'followupHours': 168, 'rawEvents': 109950743,
              'cohortPairs': quality['main_cohort_n'], 'excludedTies': quality['excluded_ambiguous_order'],
              'definition': 'First observed valid user-category view, with seven complete days of follow-up; ambiguous ordering excluded.',
              'categories': [], 'monthly': []}
    for row in summary:
        key = row['category']
        c = {'id': key, 'label': key.capitalize(), 'viewers': int(row['cohort_n']),
             'initial': int(row['buyers_initial']), 'buyers': int(row['buyers_7d']),
             'buyers24': int(row['buyers_24h']), 'later': int(row['additional_later_buyers']),
             'meanHours': float(row['mean_purchase_hours_7d']),
             'medianHours': float(row['median_purchase_hours_7d']),
             'hours': [0]*168, 'minutes': [0]*60}
        a = actual[key]
        assert a[:3] == (c['viewers'], c['initial'], c['buyers'])
        assert abs(a[3]-c['meanHours']) < 1e-8 and abs(a[4]-c['medianHours']) < 1e-8
        for category, i, n in bins:
            if category == key:
                assert 0 <= i < 168
                c['hours'][i] = n
        for category, i, n in minutes:
            if category == key:
                assert 0 <= i < 60
                c['minutes'][i] = n
        c['cumulative'] = [0]
        for n in c['hours']:
            c['cumulative'].append(c['cumulative'][-1]+n)
        result['categories'].append(c)
    with (EVIDENCE / 'monthly_summary.csv').open() as f:
        for row in csv.DictReader(f):
            result['monthly'].append({'category': row['category'], 'month': row['cohort_month'],
                'buyers': int(row['buyers_7d']), 'later': int(row['additional_later_buyers'])})
    validate(result)
    destination = ROOT / 'data'
    destination.mkdir(exist_ok=True)
    payload = json.dumps(result, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    (destination / 'aggregates.json').write_text(payload+'\n')
    (destination / 'aggregates.js').write_text('window.ARTICLE_DATA = '+payload+';\n')
    print(f'Validated and exported five categories, 840 hourly bins, 300 minute bins: {len(payload):,} bytes.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', type=Path, default=DEFAULT_DB)
    export(parser.parse_args().database)
