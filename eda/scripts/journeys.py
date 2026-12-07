"""Exact seven-day journeys from first observed views across all source months.

Private intermediates contain identifiers. Only aggregated outputs leave the cache.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

from analyze import ROOT, PRICE_EDGES, PRICE_LABELS, connect, log, rows, write_json
from ingest import CACHE, quote, disk_guard

VERSION = 1
CUTS = [0, 60, 300, 900, 1800, 3600, 10800, 21600, 43200, 86400, 172800,
        259200, 345600, 432000, 518400, 604800]
VARIANTS = [
    ('baseline', 'All eligible journeys', 'true'),
    ('known', 'Known entry labels', 'known_labels'),
    ('stable', 'Stable, known entry-product labels', 'known_labels AND stable_product'),
    ('recording', 'No flagged recording dates in window', 'NOT flagged_window'),
    ('sessions', 'Unambiguous initial session, at most 24 hours', 'initial_valid AND NOT long_initial'),
    ('combined', 'All checks together', 'known_labels AND stable_product AND NOT flagged_window AND initial_valid AND NOT long_initial'),
]
GROUPS = 'GROUPING SETS ((month,category),(category))'
PERIOD = "CASE WHEN grouping(month)=1 THEN 'All' ELSE month END"


def stage(con, name, sql):
    exists = con.execute('SELECT count(*) FROM information_schema.tables WHERE table_name=?', [name]).fetchone()[0]
    if exists:
        log('Reusing completed stage '+name)
    else:
        log('Building '+name)
        con.execute('CREATE TABLE '+name+' AS '+sql)
        con.execute('CHECKPOINT')


def partition_stage(con, name, sql, field='j.start_time', finish=None, shards=1):
    """Keep high-cardinality joins within one entry month without sampling."""
    if con.execute('SELECT count(*) FROM information_schema.tables WHERE table_name=?',[name]).fetchone()[0]:
        log('Reusing completed stage '+name)
        return
    months=[r[0] for r in con.execute("SELECT DISTINCT strftime(start_time,'%Y-%m') FROM j_first ORDER BY 1").fetchall()]
    parts=[]
    for month in months:
        part=name+'_'+month.replace('-','')
        if field.endswith('.month'):
            condition=field+'='+quote(month)
        else:
            date=quote(month+'-01')+'::TIMESTAMP'
            condition=f"{field}>={date} AND {field}<{date}+INTERVAL '1 month'"
        event_condition=f"e.ts>={quote(month+'-01')}::TIMESTAMP AND e.ts<{quote(month+'-01')}::TIMESTAMP+INTERVAL '1 month'+INTERVAL '7 days'"
        for shard in range(shards):
            part_name=part if shards==1 else f'{part}_{shard}'
            part_condition=condition if shards==1 else f'({condition}) AND hash(j.user_id)%{shards}={shard}'
            stage(con,part_name,sql.replace('__FILTER__',part_condition).replace('__EVENT_FILTER__',event_condition))
            parts.append(part_name)
    union=' UNION ALL '.join('SELECT * FROM '+p for p in parts)
    stage(con,name,finish.format(union=union) if finish else union)
    for part in parts:
        con.execute('DROP TABLE '+part)
    con.execute('CHECKPOINT')


def build(con, end, flagged_dates):
    """Input views e, sessions, product_labels; all dates and timestamps are UTC."""
    con.execute("CREATE OR REPLACE VIEW j_scoped AS SELECT * FROM e UNION ALL SELECT * REPLACE('All' AS category) FROM e")
    stage(con, 'j_first', """SELECT user_id,
       CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,min(ts) start_time
       FROM e WHERE event_type='view' AND user_id IS NOT NULL
       GROUP BY GROUPING SETS ((user_id,category),(user_id))""")
    partition_stage(con, 'j_entry_all', """SELECT j.user_id,j.category,j.start_time,
       strftime(j.start_time,'%Y-%m') AS month,
       min(e.product_id) first_product,count(DISTINCT e.product_id) product_choices,
       min(e.price) entry_price,count(DISTINCT e.price) price_choices,
       bool_and(e.price IS NOT NULL AND isfinite(e.price) AND e.price>=0) valid_prices,
       min(e.session_id) initial_session,
       count(DISTINCT e.session_id)=1 AND count(*) FILTER(WHERE e.session_id IS NULL)=0 AS initial_valid,
       bool_and(e.brand IS NOT NULL AND e.category_code IS NOT NULL) known_labels
       FROM j_first j JOIN j_scoped e ON j.user_id=e.user_id AND j.start_time=e.ts
       AND j.category=e.category AND e.event_type='view'
       WHERE __FILTER__ GROUP BY j.user_id,j.category,j.start_time""")
    stage(con, 'j_entries', f"SELECT * FROM j_entry_all WHERE start_time+INTERVAL '7 days'<={quote(end)}::TIMESTAMP")
    partition_stage(con, 'j_outcomes', """SELECT j.user_id,j.category,
       min(e.ts) FILTER(WHERE e.event_type='purchase') first_purchase,
       min(e.ts) FILTER(WHERE e.event_type='cart') first_cart,
       coalesce(bool_or(e.event_type='purchase' AND e.session_id=j.initial_session),false) initial_purchase
       FROM j_entries j LEFT JOIN j_scoped e ON j.user_id=e.user_id
       AND j.category=e.category
       AND e.ts>=j.start_time AND e.ts<j.start_time+INTERVAL '7 days' AND __EVENT_FILTER__
       AND e.event_type IN ('cart','purchase') WHERE __FILTER__ GROUP BY j.user_id,j.category""")
    # Same-product price outcomes ignore later category labels, so recoding a product
    # cannot itself make that exact-product purchase disappear from this analysis.
    partition_stage(con, 'j_product_outcomes', """SELECT j.user_id,j.category,
       min(e.ts) same_product_purchase
       FROM j_entries j LEFT JOIN e ON j.user_id=e.user_id AND j.first_product=e.product_id
       AND e.event_type='purchase' AND e.ts>=j.start_time AND e.ts<j.start_time+INTERVAL '7 days' AND __EVENT_FILTER__
       WHERE j.product_choices=1 AND j.price_choices=1 AND j.valid_prices AND __FILTER__
       GROUP BY j.user_id,j.category""")
    stage(con, 'j_long_sessions', """SELECT user_id,session_id FROM sessions
       WHERE end_time>start_time+INTERVAL '24 hours'""")
    date_test = ' OR '.join(f"(j.start_time<{quote(d)}::DATE+INTERVAL '1 day' AND j.start_time+INTERVAL '7 days'>{quote(d)}::DATE)" for d in flagged_dates) or 'false'
    partition_stage(con, 'j_metrics', f"""SELECT j.*,o.first_purchase,o.first_cart,o.initial_purchase,
       epoch(o.first_purchase)-epoch(j.start_time) delay_seconds,
       epoch(o.first_cart)-epoch(j.start_time) cart_seconds,
       p.same_product_purchase,
       coalesce(j.product_choices=1 AND l.brands<=1 AND l.categories<=1,false) stable_product,
       (ls.session_id IS NOT NULL) long_initial,({date_test}) flagged_window
       FROM j_entries j JOIN j_outcomes o USING(user_id,category)
       LEFT JOIN j_product_outcomes p USING(user_id,category)
       LEFT JOIN product_labels l ON j.first_product=l.product_id
       LEFT JOIN j_long_sessions ls ON j.user_id=ls.user_id AND j.initial_session=ls.session_id WHERE __FILTER__""")
    partition_stage(con, 'j_visits', """SELECT j.user_id,j.category,j.month,count(DISTINCT e.session_id) observed_sessions,
       count(*) FILTER(WHERE e.session_id IS NULL) missing_session_events
       FROM j_metrics j JOIN j_scoped e ON j.user_id=e.user_id AND j.category=e.category
       AND e.ts>=j.start_time AND e.ts<=j.first_purchase AND __EVENT_FILTER__
       WHERE j.first_purchase IS NOT NULL AND __FILTER__ GROUP BY j.user_id,j.category,j.month""")
    # A simultaneous timestamp is a set of event types, never an arbitrary ordering.
    partition_stage(con, 'j_timestamp_states', """SELECT j.user_id,j.category,j.month,e.ts,
       bit_or(CASE e.event_type WHEN 'view' THEN 1 WHEN 'cart' THEN 2 WHEN 'purchase' THEN 4 ELSE 8 END) mask
       FROM j_metrics j JOIN j_scoped e ON j.user_id=e.user_id AND j.category=e.category
       AND e.ts>=j.start_time AND e.ts<j.start_time+INTERVAL '7 days' AND __EVENT_FILTER__
       AND (j.first_purchase IS NULL OR e.ts<=j.first_purchase)
       WHERE __FILTER__ GROUP BY j.user_id,j.category,j.month,e.ts""")
    partition_stage(con, 'j_transitions', """WITH named AS (
       SELECT *,CASE mask WHEN 1 THEN 'View' WHEN 2 THEN 'Cart' WHEN 4 THEN 'Purchase'
       WHEN 8 THEN 'Other' ELSE 'Simultaneous' END state FROM j_timestamp_states j WHERE __FILTER__), ordered AS (
       SELECT month,category,state,coalesce(lead(state) OVER(PARTITION BY user_id,category ORDER BY ts),'End') next_state
       FROM named)
       SELECT month,category,state,next_state,count(*) n FROM ordered GROUP BY 1,2,3,4""", field='j.month', shards=4,
       finish="SELECT CASE WHEN grouping(month)=1 THEN 'All' ELSE month END period,category,state,next_state,sum(n)::BIGINT n FROM ({union}) GROUP BY GROUPING SETS ((month,category,state,next_state),(category,state,next_state))")


def summarize_journeys(con):
    log('Aggregating journey views and sensitivity comparisons')
    statistics = """count(*) viewers,count(first_purchase) buyers,count(first_cart) carters,
       avg(delay_seconds)/3600 mean_hours,quantile_cont(delay_seconds,.25)/3600 q25_hours,
       median(delay_seconds)/3600 median_hours,quantile_cont(delay_seconds,.75)/3600 q75_hours,
       quantile_cont(delay_seconds,.9)/3600 p90_hours,
       count(*) FILTER(WHERE initial_valid) comparable_viewers,
       count(*) FILTER(WHERE initial_valid AND first_purchase IS NOT NULL) comparable_buyers,
       count(*) FILTER(WHERE initial_valid AND initial_purchase) initial_buyers,
       count(*) FILTER(WHERE first_purchase=start_time) zero_delay_buyers,
       count(*) FILTER(WHERE product_choices=1 AND price_choices=1 AND valid_prices) price_eligible,
       count(*) FILTER(WHERE long_initial) long_initial_count"""
    result={'summary':rows(con,f'SELECT {PERIOD} period,category,{statistics} FROM j_metrics GROUP BY {GROUPS}')}
    cases = ' '.join(f'WHEN delay_seconds<={value} THEN {i}' for i,value in enumerate(CUTS))
    histogram = rows(con,f"""SELECT {PERIOD} period,category,CASE {cases} END bin,count(*) n
       FROM j_metrics WHERE first_purchase IS NOT NULL
       GROUP BY GROUPING SETS ((month,category,bin),(category,bin))""")
    hist = {(r['period'],r['category'],r['bin']):r['n'] for r in histogram}
    result['curves']=[]
    for s in result['summary']:
        total=0
        for i,seconds in enumerate(CUTS):
            total+=hist.get((s['period'],s['category'],i),0)
            result['curves'].append({'period':s['period'],'category':s['category'],'seconds':seconds,
                                    'buyersBy':total,'viewers':s['viewers'],'buyers':s['buyers']})
    result['visits']=rows(con,f"""SELECT {PERIOD} period,category,
       CASE WHEN observed_sessions=1 THEN 0 WHEN observed_sessions=2 THEN 1
       WHEN observed_sessions=3 THEN 2 WHEN observed_sessions<=5 THEN 3
       WHEN observed_sessions<=10 THEN 4 ELSE 5 END bin,count(*) n
       FROM j_visits WHERE observed_sessions>0 AND missing_session_events=0
       GROUP BY GROUPING SETS ((month,category,bin),(category,bin)) ORDER BY period,category,bin""")
    result['visitCoverage']=rows(con,f"""SELECT {PERIOD} period,category,count(*) buyers,
       count(*) FILTER(WHERE observed_sessions>0 AND missing_session_events=0) included,
       count(*) FILTER(WHERE missing_session_events>0) missing_ids
       FROM j_visits GROUP BY {GROUPS}""")
    result['transitions']=rows(con,'SELECT * FROM j_transitions ORDER BY period,category,state,next_state')
    price_cases=' '.join(f'WHEN entry_price<{edge} THEN {i-1}' for i,edge in enumerate(PRICE_EDGES) if i)
    result['prices']=rows(con,f"""SELECT {PERIOD} period,category,CASE {price_cases} ELSE 10 END bin,
       count(*) viewers,count(same_product_purchase) buyers
       FROM j_metrics WHERE product_choices=1 AND price_choices=1 AND valid_prices
       GROUP BY GROUPING SETS ((month,category,bin),(category,bin)) ORDER BY period,category,bin""")
    result['sensitivity']=[]
    for code,label,condition in VARIANTS:
        for r in rows(con,f'SELECT {PERIOD} period,category,{statistics} FROM j_metrics WHERE {condition} GROUP BY {GROUPS}'):
            result['sensitivity'].append({'variant':code,'label':label,**r})
    result['coverage']=rows(con,f"""SELECT {PERIOD} period,category,count(*) first_viewers,
       count(*) FILTER(WHERE (user_id,category) IN (SELECT user_id,category FROM j_entries)) eligible
       FROM j_entry_all GROUP BY {GROUPS}""")
    result['stateCounts']=rows(con,f"SELECT {PERIOD} period,category,count(*) n FROM j_timestamp_states GROUP BY {GROUPS}")
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=CACHE)
    args=parser.parse_args();cache=args.cache
    public=json.loads((ROOT/'data/eda.json').read_text())
    end='2020-05-01 00:00:00'
    flagged=[{'date':r['date'],'views':r['views'],'purchases':r['purchases']}
             for r in public['daily'] if r['category']=='All' and r['views']>=100000 and r['purchases']/r['views']<.0001]
    con=connect(cache,cache/f'journeys-v{VERSION}.duckdb')
    con.execute("SET memory_limit='6GB'; SET threads=2")
    con.execute('ATTACH '+quote(cache/'eda.duckdb')+' AS base (READ_ONLY)')
    for name in ['e','sessions','product_labels']:
        con.execute(f'CREATE OR REPLACE VIEW {name} AS SELECT * FROM base.{name}')
    disk_guard(cache)
    build(con,end,[r['date'] for r in flagged])
    result=summarize_journeys(con)
    con.close()
    meta={'version':VERSION,'generatedAt':datetime.now(timezone.utc).isoformat(),
          'windowSeconds':604800,'coverageEndExclusive':end,'months':public['months'],
          'entryRule':'First observed view per recorded user and category across all seven files; All is independently computed per user.',
          'outcomeRule':'Recorded purchase at or after entry and strictly before entry plus seven days; category outcomes follow recorded category labels.',
          'priceRule':'Unique first-timestamp viewed product and valid unambiguous price; outcome is a purchase of that exact product, even if its label changes.',
          'flagRule':'At least 100,000 view events but fewer than 0.0001 purchase events per view on a UTC day; diagnostic, not confirmed tracking failure.',
          'flaggedDates':flagged,'priceLabels':PRICE_LABELS,
          'sourceHashes':[p['source_sha256'] for p in public['profiles']],
          'variants':[{'id':code,'label':label} for code,label,_ in VARIANTS]}
    output={'meta':meta,**result}
    write_json(ROOT/'data/journeys.json',output)
    (ROOT/'data/journeys.js').write_text('window.JOURNEY_DATA='+json.dumps(output,separators=(',',':'),allow_nan=False)+';\n')
    total=next(r for r in result['summary'] if r['period']=='All' and r['category']=='All')
    log(f'COMPLETE: {total["viewers"]:,} eligible first-view users; {total["buyers"]:,} seven-day purchasers.')


if __name__=='__main__':
    main()
