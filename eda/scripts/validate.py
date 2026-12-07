"""Reconcile published counts, denominators and distributions against source records."""
import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
import math
from pathlib import Path

from analyze import ROOT, connect, define_events
from ingest import CACHE, MONTHS


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=CACHE)
    args = parser.parse_args()
    d = json.loads((ROOT/'data/eda.json').read_text())
    checks = []

    def check(name, condition):
        if not condition:
            raise AssertionError(name)
        checks.append(name)

    def close(a, b):
        return math.isclose(a or 0, b or 0, rel_tol=1e-9, abs_tol=.01)

    js = (ROOT/'data/eda.js').read_text()
    check('JSON and local-file bundle agree', json.loads(js.removeprefix('window.EDA_DATA=').strip().removesuffix(';')) == d)
    check('Seven expected months', d['months'] == ['2019-10','2019-11','2019-12','2020-01','2020-02','2020-03','2020-04'])
    summaries = {(r['period'],r['category']):r for r in d['summary']}
    additive = ['events','views','carts','removes','purchases','missing_brand','missing_category']
    for p, month in zip(d['profiles'], d['months']):
        s = summaries[month,'All']
        check(month+' source coverage', s['events'] == p['rows'] - p['quality']['missing_ts'])
        check(month+' complete UTC month', p['first_time'].startswith(month+'-01') and p['last_time'].startswith(month))
        check(month+' source event classes', sum(p['event_types'].values()) == p['rows'])
        for kind, field in [('view','views'),('cart','carts'),('purchase','purchases')]:
            check(month+' '+kind+' agrees with source', s[field] == p['event_types'].get(kind,0))
        check(month+' archive provenance', len(p['source_sha256']) == 64 and p['source_bytes'] > 0)

    for (period, category), s in summaries.items():
        label = period+' '+category
        check(label+' user denominator', 0 <= s['buyers'] <= s['users'] <= s['events'])
        check(label+' event partition', s['views']+s['carts']+s['removes']+s['purchases'] == s['events'])
        if category == 'All':
            for key in additive:
                check(label+' category sum '+key, sum(r[key] for r in d['summary'] if r['period']==period and r['category']!='All') == s[key])
        if period == 'All':
            for key in additive:
                check(label+' monthly sum '+key, sum(r[key] for r in d['summary'] if r['period']!='All' and r['category']==category) == s[key])
        else:
            for key in ['events','views','carts','purchases']:
                check(label+' daily '+key, sum(r[key] for r in d['daily'] if r['date'].startswith(period) and r['category']==category) == s[key])
        for key in ['events','views','carts','purchases']:
            check(label+' calendar '+key, sum(r[key] for r in d['clock'] if r['period']==period and r['category']==category) == s[key])
        hist = [r for r in d['priceBins'] if r['period']==period and r['category']==category]
        check(label+' price distribution coverage', sum(r['n'] for r in hist) == s.get('priced',0))
        if s.get('priced',0):
            check(label+' quantiles ordered', 0 <= s['q25'] <= s['median'] <= s['q75'] <= s['p90'])
            check(label+' price mean', close(s['mean']*s['priced'],s['value']))
        tax = [r for r in d['taxonomy'] if r['period']==period and (category=='All' or r['category']==category)]
        check(label+' taxonomy totals', sum(r['events'] for r in tax)==s['events'] and sum(r['purchases'] for r in tax)==s['purchases'])

    for key in ['priceBins','buyerFrequency','sessionSizes','browsing']:
        check(key+' bins are unique', len({(r['period'],r.get('category'),r['bin']) for r in d[key]}) == len(d[key]))
    for r in d['concentration']:
        points = r['points']
        check(r['period']+' '+r['category']+' concentration coverage', 0 <= r['knownPurchases'] <= r['allPurchases'] == summaries[r['period'],r['category']]['purchases'])
        check(r['period']+' '+r['category']+' concentration monotonic', all(a['rank']<b['rank'] and a['share']<=b['share'] for a,b in zip(points,points[1:])))
        check(r['period']+' '+r['category']+' concentration endpoints', points[0]['rank']==0 and points[0]['share']==0 and points[-1]['rank']==r['brands'] and (points[-1]['share']==1 if r['brands'] else points[-1]['share']==0))
    check('Unique retained brand rows', len({(r['period'],r['category'],r['brand']) for r in d['brands']}) == len(d['brands']))

    for period in [*d['months'],'All']:
        sessions = d['populationTotals']['sessions'] if period=='All' else next(r['n'] for r in d['sessionMonthly'] if r['month']==period)
        buyers = d['populationTotals']['buyer_sessions'] if period=='All' else next(r['purchased'] for r in d['sessionMonthly'] if r['month']==period)
        for key in ['sessionOutcomes','sessionSizes']:
            check(period+' '+key+' exhaustive', sum(r['n'] for r in d[key] if r['period']==period)==sessions)
        check(period+' browsing exhaustive', sum(r['n'] for r in d['browsing'] if r['period']==period)==buyers)
        check(period+' purchasing outcomes', sum(r['n'] for r in d['sessionOutcomes'] if r['period']==period and r['outcome'].startswith('Purchase'))==buyers)
        check(period+' buyer frequency denominator', sum(r['n'] for r in d['buyerFrequency'] if r['period']==period)==summaries[period,'All']['buyers'])
    check('Session month partition', sum(r['n'] for r in d['sessionMonthly'])==d['populationTotals']['sessions'])
    check('First observed users partition full population', sum(r['first_observed'] for r in d['userActivity'])==d['populationTotals']['users'])
    for r in d['userActivity']:
        check(r['month']+' user activity partition', r['first_observed']+r['returning']==r['users']==summaries[r['month'],'All']['users'])
    for i, cohort in enumerate(d['months']):
        group = sorted((r for r in d['cohorts'] if r['cohort']==cohort),key=lambda r:r['offset'])
        check(cohort+' observable cohort cells', len(group)==7-i and [r['offset'] for r in group]==list(range(7-i)))
        check(cohort+' cohort baseline', group[0]['active']==group[0]['size'])
        check(cohort+' cohort denominator', all(0<=r['active']<=r['size'] and 0<=r['everBuyers']<=r['size'] and r['size']==group[0]['size'] for r in group))
        check(cohort+' cumulative buyers monotonic', all(a['everBuyers']<=b['everBuyers'] for a,b in zip(group,group[1:])))
    for field in ['brand','category']:
        check(field+' product-label coverage', sum(r['n'] for r in d['productConsistency'] if r['field']==field)==d['populationTotals']['products'])

    # Source-level checks are independent of the serialized analysis bundles.
    con = connect(args.cache)
    define_events(con,[args.cache/'events'/f'{m}.parquet' for m in MONTHS])
    rows, users, buyers, products, finite_bad = con.execute("""SELECT count(*),count(DISTINCT user_id),
        count(DISTINCT user_id) FILTER(WHERE event_type='purchase'),count(DISTINCT product_id),
        count(*) FILTER(WHERE price IS NOT NULL AND NOT isfinite(price)) FROM raw""").fetchone()
    total = summaries['All','All']
    check('Independent full raw count', rows==total['events']==411709736)
    check('Independent distinct IDs, not summed monthly', (users,buyers,products)==(total['users'],total['buyers'],total['products']))
    check('No unreported nonfinite source prices', finite_bad==0)
    sample = con.execute("""SELECT count(*),count(DISTINCT user_id),count(*) FILTER(WHERE event_type='purchase'),
        median(price) FILTER(WHERE event_type='purchase' AND price>=0 AND isfinite(price))
        FROM raw WHERE ts>='2020-04-01' AND ts<'2020-05-01' AND category_code LIKE 'electronics.%'""").fetchone()
    s = summaries['2020-04','electronics']
    check('Independent selected category-period and median', sample[:3]==(s['events'],s['users'],s['purchases']) and close(sample[3],s['median']))
    con.close()
    report={'passed':len(checks),'sourceEvents':rows,'users':users,'buyers':buyers,'nonfinitePrices':finite_bad,
            'checkedAt':datetime.now(timezone.utc).isoformat(),'checks':checks}
    out=ROOT/'qa';out.mkdir(exist_ok=True)
    (out/'validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(f'PASS: {len(checks):,} reconciliation checks; {rows:,} source events; {users:,} distinct recorded users.')


if __name__=='__main__':
    main()
