"""Reconcile journey exports and audit an independent deterministic raw-record slice."""
import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path

import duckdb

from analyze import ROOT
from ingest import CACHE, quote
from journeys import CUTS, VERSION


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=CACHE)
    args=parser.parse_args()
    d=json.loads((ROOT/'data/journeys.json').read_text())
    original=json.loads((ROOT/'data/eda.json').read_text())
    checks=[]
    def check(label,result):
        if not result:raise AssertionError(label)
        checks.append(label)
    check('Both journey export formats agree',json.loads((ROOT/'data/journeys.js').read_text().removeprefix('window.JOURNEY_DATA=').strip().removesuffix(';'))==d)
    check('Source identity matches main dashboard',d['meta']['sourceHashes']==[p['source_sha256'] for p in original['profiles']])
    groups={(r['period'],r['category']):r for r in d['summary']}
    check('Unique summary grains',len(groups)==len(d['summary']))
    for (period,category),s in groups.items():
        label=f'{period} {category}'
        check(label+' denominator bounds',0<=s['buyers']<=s['viewers'] and 0<=s['initial_buyers']<=s['comparable_buyers']<=s['comparable_viewers']<=s['viewers'])
        check(label+' timing bounds',all(v is None or 0<=v<168 for v in [s['mean_hours'],s['median_hours'],s['q25_hours'],s['q75_hours'],s['p90_hours']]))
        if s['buyers']:
            check(label+' ordered quantiles',s['q25_hours']<=s['median_hours']<=s['q75_hours']<=s['p90_hours'])
        curves=sorted((r for r in d['curves'] if (r['period'],r['category'])==(period,category)),key=lambda r:r['seconds'])
        check(label+' time grid', [r['seconds'] for r in curves]==CUTS)
        check(label+' CDF endpoints',curves[0]['buyersBy']==s['zero_delay_buyers'] and curves[-1]['buyersBy']==s['buyers'])
        check(label+' CDF counts',all(0<=r['buyersBy']<=r['buyers']==s['buyers'] and r['viewers']==s['viewers'] for r in curves))
        check(label+' CDF monotonic',all(a['buyersBy']<=b['buyersBy'] for a,b in zip(curves,curves[1:])))
        price=[r for r in d['prices'] if (r['period'],r['category'])==(period,category)]
        check(label+' price denominator',sum(r['viewers'] for r in price)==s['price_eligible'])
        check(label+' price bounds',all(0<=r['buyers']<=r['viewers'] for r in price))
        coverage=next(r for r in d['coverage'] if (r['period'],r['category'])==(period,category))
        check(label+' observation-window exclusions',coverage['eligible']==s['viewers']<=coverage['first_viewers'])
        visits=[r for r in d['visits'] if (r['period'],r['category'])==(period,category)]
        vc=next((r for r in d['visitCoverage'] if (r['period'],r['category'])==(period,category)),None)
        if vc:
            check(label+' visit denominator',sum(r['n'] for r in visits)==vc['included']<=vc['buyers']==s['buyers'])
            check(label+' excluded visit IDs',vc['included']+vc['missing_ids']==vc['buyers'])
        transitions=[r for r in d['transitions'] if (r['period'],r['category'])==(period,category)]
        check(label+' one sequence end per eligible user',sum(r['n'] for r in transitions if r['next_state']=='End')==s['viewers'])
        states=next(r['n'] for r in d['stateCounts'] if (r['period'],r['category'])==(period,category))
        check(label+' transitions include every timestamp state',sum(r['n'] for r in transitions)==states)
        check(label+' stops at first purchase',all(r['next_state']=='End' for r in transitions if r['state']=='Purchase'))
        variants=[r for r in d['sensitivity'] if (r['period'],r['category'])==(period,category)]
        baseline=next(r for r in variants if r['variant']=='baseline')
        check(label+' sensitivity baseline',all(baseline[k]==v for k,v in s.items()))
        check(label+' sensitivity subsets',all(r['viewers']<=s['viewers'] and r['buyers']<=s['buyers'] for r in variants))
        if period=='All':
            for field in ['viewers','buyers','carters','comparable_viewers','comparable_buyers','initial_buyers','price_eligible']:
                check(label+' cohort partition '+field,sum(r[field] for r in d['summary'] if r['category']==category and r['period']!='All')==s[field])

    con=duckdb.connect(str(args.cache/f'journeys-v{VERSION}.duckdb'),read_only=True)
    con.execute('ATTACH '+quote(args.cache/'eda.duckdb')+' AS base (READ_ONLY)')
    check('All eligible windows complete',con.execute("SELECT count(*) FROM j_metrics WHERE start_time+INTERVAL '7 days'>'2020-05-01'::TIMESTAMP").fetchone()[0]==0)
    check('All recorded outcomes within window',con.execute("SELECT count(*) FROM j_metrics WHERE first_purchase<start_time OR first_purchase>=start_time+INTERVAL '7 days'").fetchone()[0]==0)
    # This is a verification slice, not a sample used to construct the dashboard.
    raw=con.execute("SELECT user_id,category,ts,event_type,product_id,price,session_id FROM base.e WHERE user_id % 10000=42 ORDER BY user_id,ts").fetchall()
    events=defaultdict(list)
    for row in raw:events[row[0]].append(row)
    exported={(r[0],r[1]):r[2:] for r in con.execute("SELECT user_id,category,start_time,first_purchase,first_cart,initial_valid,initial_purchase,entry_price,product_choices,price_choices,same_product_purchase FROM j_metrics WHERE user_id % 10000=42").fetchall()}
    end=datetime(2020,5,1)
    audited=0
    for user,records in events.items():
        scopes={'All',*(r[1] for r in records if r[3]=='view')}
        for category in scopes:
            scoped=[r for r in records if category=='All' or r[1]==category]
            views=[r for r in scoped if r[3]=='view']
            if not views:continue
            start=min(r[2] for r in views)
            if start+timedelta(days=7)>end:
                check('Excluded late sample entry '+str(audited),(user,category) not in exported)
                continue
            first=[r for r in views if r[2]==start]
            products={r[4] for r in first};prices={r[5] for r in first if r[5] is not None};session_ids={r[6] for r in first}
            valid_session=len(session_ids)==1 and None not in session_ids
            inside=[r for r in scoped if start<=r[2]<start+timedelta(days=7)]
            bought=[r for r in inside if r[3]=='purchase'];carted=[r for r in inside if r[3]=='cart']
            initial=min(x for x in session_ids if x is not None) if session_ids-{None} else None
            initial_purchase=any(r[6]==initial for r in bought) if initial is not None else False
            product_purchase=None
            if len(products)==1 and len(prices)==1 and all(r[5] is not None and math.isfinite(r[5]) and r[5]>=0 for r in first):
                matching=[r[2] for r in records if r[3]=='purchase' and r[4] in products and start<=r[2]<start+timedelta(days=7)]
                product_purchase=min(matching) if matching else None
            expected=(start,min((r[2] for r in bought),default=None),min((r[2] for r in carted),default=None),valid_session,initial_purchase,min(prices) if prices else None,len(products),len(prices),product_purchase)
            check('Independent raw journey '+str(audited),exported.get((user,category))==expected)
            audited+=1
    con.close()
    report={'passed':len(checks),'independentJourneys':audited,'verificationSliceEvents':len(raw),'checkedAt':datetime.now(timezone.utc).isoformat(),'checks':checks}
    (ROOT/'qa').mkdir(exist_ok=True)
    (ROOT/'qa/journey-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(f'PASS: {len(checks):,} checks; {audited:,} journeys independently reconstructed from {len(raw):,} raw events.')


if __name__=='__main__':
    main()
