"""Build reproducible public EDA aggregates from every complete monthly source."""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import time

import duckdb

from ingest import CACHE, MONTHS, quote, disk_guard

ROOT = Path(__file__).resolve().parents[1]
VERSION = 1
PRICE_EDGES = [0, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000]
PRICE_LABELS = ['0–<25', '25–<50', '50–<100', '100–<250', '250–<500', '500–<1,000',
                '1,000–<2,500', '2,500–<5,000', '5,000–<10,000', '10,000–<25,000', '25,000+']


def log(text):
    print(datetime.now().strftime('%H:%M:%S') + ' ' + text, flush=True)


def rows(con, sql):
    cur = con.execute(sql)
    names = [x[0] for x in cur.description]
    def clean(value):
        if isinstance(value, float):
            return round(value, 8) if math.isfinite(value) else None
        if hasattr(value, 'isoformat'):
            return value.isoformat()
        return value
    return [{k: clean(v) for k, v in zip(names, row)} for row in cur.fetchall()]


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.partial')
    tmp.write_text(json.dumps(obj, separators=(',', ':'), allow_nan=False))
    tmp.replace(path)


def connect(cache, database=':memory:'):
    con = duckdb.connect(str(database))
    con.execute("SET TimeZone='UTC'; SET memory_limit='4GB'; SET threads=3; SET preserve_insertion_order=false")
    temp = cache / 'analysis-tmp'
    temp.mkdir(exist_ok=True)
    con.execute('SET temp_directory=' + quote(temp))
    con.execute("SET max_temp_directory_size='24GB'")
    return con


def define_events(con, files):
    paths = '[' + ','.join(quote(f) for f in files) + ']'
    con.execute(f'CREATE OR REPLACE VIEW raw AS SELECT * FROM read_parquet({paths})')
    con.execute("""CREATE OR REPLACE VIEW e AS SELECT *,
       coalesce(nullif(split_part(category_code,'.',1),''),'Unknown') AS category,
       coalesce(brand,'Unknown') AS brand_label,
       coalesce(category_code,'Unknown') AS taxonomy,
       strftime(ts,'%Y-%m') AS month
       FROM raw WHERE ts IS NOT NULL""")
    con.execute("CREATE OR REPLACE VIEW p AS SELECT * FROM e WHERE event_type='purchase'")


PRICE_STATS = """count(*) FILTER(WHERE price>=0 AND isfinite(price)) AS priced,
    sum(price) FILTER(WHERE price>=0 AND isfinite(price)) AS value,
    avg(price) FILTER(WHERE price>=0 AND isfinite(price)) AS mean,
    quantile_cont(price,.25) FILTER(WHERE price>=0 AND isfinite(price)) AS q25,
    quantile_cont(price,.5) FILTER(WHERE price>=0 AND isfinite(price)) AS median,
    quantile_cont(price,.75) FILTER(WHERE price>=0 AND isfinite(price)) AS q75,
    quantile_cont(price,.9) FILTER(WHERE price>=0 AND isfinite(price)) AS p90"""


def summarize(con, period, daily=True):
    log(period + ': users, product activity and category denominators')
    result = {'period': period}
    summary = rows(con, """SELECT CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,
      count(*) events, count(*) FILTER(WHERE event_type='view') AS "views",
      count(*) FILTER(WHERE event_type='cart') carts,
      count(*) FILTER(WHERE event_type='remove_from_cart') removes,
      count(*) FILTER(WHERE event_type='purchase') purchases,
      count(DISTINCT user_id) users,
      count(DISTINCT user_id) FILTER(WHERE event_type='purchase') buyers,
      count(DISTINCT product_id) products,
      count(*) FILTER(WHERE brand IS NULL) missing_brand,
      count(*) FILTER(WHERE category_code IS NULL) missing_category
      FROM e GROUP BY GROUPING SETS ((category),())""")
    price = rows(con, "SELECT CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category," +
                 PRICE_STATS + " FROM p GROUP BY GROUPING SETS ((category),())")
    pricing = {x['category']: x for x in price}
    for s in summary:
        s.update({k: v for k, v in pricing.get(s['category'], {}).items() if k != 'category'})
        s['period'] = period
    result['summary'] = summary
    if daily:
        log(period + ': daily trends and UTC calendar patterns')
        result['daily'] = rows(con, """SELECT ts::DATE::VARCHAR date,
          CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,
          count(*) events, count(*) FILTER(WHERE event_type='view') AS "views",
          count(*) FILTER(WHERE event_type='cart') carts,
          count(*) FILTER(WHERE event_type='purchase') purchases,
          count(DISTINCT user_id) users,
          count(DISTINCT user_id) FILTER(WHERE event_type='purchase') buyers,
          sum(price) FILTER(WHERE event_type='purchase' AND price>=0 AND isfinite(price)) AS value
          FROM e GROUP BY GROUPING SETS ((ts::DATE,category),(ts::DATE)) ORDER BY date,category""")
        result['clock'] = rows(con, """SELECT CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,
          isodow(ts)-1 AS weekday, hour(ts) AS hour, count(*) events,
          count(*) FILTER(WHERE event_type='view') AS "views",
          count(*) FILTER(WHERE event_type='cart') carts,
          count(*) FILTER(WHERE event_type='purchase') purchases
          FROM e GROUP BY GROUPING SETS ((category,isodow(ts),hour(ts)),(isodow(ts),hour(ts)))""")
    log(period + ': brand prices, concentration and taxonomy')
    brands = rows(con, "SELECT CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,"
                  "brand_label brand, count(*) purchases," + PRICE_STATS +
                  " FROM p GROUP BY GROUPING SETS ((category,brand_label),(brand_label))")
    result['brands'], result['concentration'] = [], []
    groups = defaultdict(list)
    for row in brands:
        row['period'] = period
        groups[row['category']].append(row)
    for category, group in groups.items():
        selected = {r['brand'] for r in sorted(group, key=lambda x: (-x['purchases'], x['brand']))[:50]}
        selected.update(r['brand'] for r in sorted(group, key=lambda x: (-(x['value'] or 0), x['brand']))[:50])
        selected.add('Unknown')
        result['brands'].extend(r for r in group if r['brand'] in selected)
        known = sorted((r for r in group if r['brand'] != 'Unknown'), key=lambda x: (-x['purchases'], x['brand']))
        total = sum(x['purchases'] for x in known)
        cumulative = [0]
        for row in known:
            cumulative.append(cumulative[-1] + row['purchases'])
        ranks = sorted({0, len(known), *[math.ceil(len(known)*i/100) for i in range(1,100)], *range(1,min(11,len(known)+1))})
        result['concentration'].append({'period': period, 'category': category, 'brands':len(known),
                                       'knownPurchases':total,'allPurchases':sum(x['purchases'] for x in group),
                                       'points':[{'rank':r,'share':cumulative[r]/total if total else 0} for r in ranks]})
    result['taxonomy'] = rows(con, "SELECT category,taxonomy,count(*) events,count(*) FILTER(WHERE event_type='purchase') purchases FROM e GROUP BY 1,2")
    cases = ' '.join(f'WHEN price < {edge} THEN {i-1}' for i, edge in enumerate(PRICE_EDGES) if i)
    result['priceBins'] = rows(con, f"""SELECT CASE WHEN grouping(category)=1 THEN 'All' ELSE category END category,
      CASE {cases} ELSE 10 END bin, count(*) n
      FROM p WHERE price>=0 AND isfinite(price)
      GROUP BY GROUPING SETS ((category,bin),(bin)) ORDER BY category,bin""")
    result['missingByEvent'] = rows(con, """SELECT coalesce(event_type,'Unknown') event_type,count(*) n,
      count(*) FILTER(WHERE category_code IS NULL) missing_category,
      count(*) FILTER(WHERE brand IS NULL) missing_brand
      FROM e GROUP BY 1""")
    for name in ['clock', 'taxonomy', 'priceBins', 'missingByEvent']:
        for row in result.get(name, []):
            row['period'] = period
    return result


def distribution(con, table, value, edges, where='true', rollup=True):
    case = ' '.join(f'WHEN {value}<={v} THEN {i}' for i,v in enumerate(edges))
    period = "CASE WHEN grouping(month)=1 THEN 'All' ELSE month END" if rollup else 'month'
    groups = 'GROUPING SETS ((month,bin),(bin))' if rollup else 'month,bin'
    return rows(con, f"""SELECT {period} period,
      CASE {case} ELSE {len(edges)} END bin,count(*) n FROM {table} WHERE {where}
      GROUP BY {groups} ORDER BY period,bin""")


def population(con, cache):
    log('Full period: recorded-user activity and first-observed cohorts')
    con.execute("""CREATE OR REPLACE TABLE user_month AS SELECT user_id,month,
      count(*) events,count(*) FILTER(WHERE event_type='purchase') purchases
      FROM e WHERE user_id IS NOT NULL GROUP BY 1,2""")
    con.execute("""CREATE OR REPLACE TABLE user_start AS SELECT user_id,min(month) cohort,
      min(month) FILTER(WHERE purchases>0) first_purchase_month,sum(purchases) purchases
      FROM user_month GROUP BY 1""")
    result = {}
    result['userActivity'] = rows(con, """SELECT u.month,count(*) users,
      count(*) FILTER(WHERE u.month=s.cohort) first_observed,
      count(*) FILTER(WHERE u.month>s.cohort) AS "returning",
      count(*) FILTER(WHERE u.purchases>0) buyers
      FROM user_month u JOIN user_start s USING(user_id) GROUP BY 1 ORDER BY 1""")
    sizes = dict(con.execute('SELECT cohort,count(*) FROM user_start GROUP BY 1').fetchall())
    active = {(r[0],r[1]):r[2] for r in con.execute('SELECT s.cohort,u.month,count(*) FROM user_month u JOIN user_start s USING(user_id) GROUP BY 1,2').fetchall()}
    purchased = {(r[0],r[1]):r[2] for r in con.execute("SELECT cohort,first_purchase_month,count(*) FROM user_start WHERE first_purchase_month IS NOT NULL GROUP BY 1,2").fetchall()}
    calendar = sorted(sizes)
    result['cohorts'] = []
    for i,cohort in enumerate(calendar):
        cumulative = 0
        for j,month in enumerate(calendar[i:]):
            cumulative += purchased.get((cohort,month),0)
            result['cohorts'].append({'cohort':cohort,'month':month,'offset':j,'size':sizes[cohort],
                                      'active':active.get((cohort,month),0),'everBuyers':cumulative})
    result['buyerFrequency'] = distribution(con,'user_month','purchases',[1,2,5,10,20,50],'purchases>0')
    result['buyerFrequency'] = [x for x in result['buyerFrequency'] if x['period'] != 'All']
    con.execute("CREATE OR REPLACE TEMP VIEW buyer_all AS SELECT 'All' AS month,purchases FROM user_start")
    result['buyerFrequency'].extend(distribution(con,'buyer_all','purchases',[1,2,5,10,20,50],'purchases>0',rollup=False))
    con.execute('CHECKPOINT')
    disk_guard(cache)
    log('Full period: sessions keyed by recorded user and session ID')
    con.execute("""CREATE OR REPLACE TABLE sessions AS SELECT user_id,session_id,
      min(ts) start_time,max(ts) end_time,strftime(min(ts),'%Y-%m') AS month,
      count(*) events,count(*) FILTER(WHERE event_type='view') AS "views",
      count(*) FILTER(WHERE event_type='cart') carts,
      count(*) FILTER(WHERE event_type='purchase') purchases,
      min(ts) FILTER(WHERE event_type='view') first_view,
      min(ts) FILTER(WHERE event_type='cart') first_cart,
      min(ts) FILTER(WHERE event_type='purchase') first_purchase
      FROM e WHERE user_id IS NOT NULL AND session_id IS NOT NULL GROUP BY 1,2""")
    con.execute("""CREATE OR REPLACE VIEW session_detail AS SELECT *,
      epoch(end_time)-epoch(start_time) duration,
      CASE WHEN purchases>0 AND first_cart<first_purchase THEN 'Purchase after cart'
           WHEN purchases>0 AND first_cart=first_purchase THEN 'Purchase/cart time tie'
           WHEN purchases>0 THEN 'Purchase without earlier cart'
           WHEN carts>0 THEN 'Cart without purchase'
           WHEN "views">0 THEN 'View without cart or purchase'
           ELSE 'Other events only' END outcome
      FROM sessions""")
    result['sessionOutcomes'] = rows(con, """SELECT CASE WHEN grouping(month)=1 THEN 'All' ELSE month END period,
      outcome,count(*) n,avg(duration)/60 mean,quantile_cont(duration,.25)/60 q25,
      median(duration)/60 median,quantile_cont(duration,.75)/60 q75,quantile_cont(duration,.9)/60 p90,
      count(*) FILTER(WHERE duration>86400) longer_day
      FROM session_detail GROUP BY GROUPING SETS ((month,outcome),(outcome))""")
    result['sessionSizes'] = distribution(con,'sessions','events',[1,2,5,10,20,50,100])
    result['sessionMonthly'] = rows(con, """SELECT month,count(*) n,count(*) FILTER(WHERE purchases>0) purchased,
      count(*) FILTER(WHERE start_time=first_purchase) purchase_at_first_second
      FROM sessions GROUP BY 1 ORDER BY 1""")
    con.execute('CHECKPOINT')
    log('Full period: distinct recorded products before first session purchase')
    con.execute("""CREATE OR REPLACE TABLE purchased_sessions AS SELECT user_id,session_id,month,first_purchase
      FROM sessions WHERE purchases>0""")
    con.execute("""CREATE OR REPLACE TABLE prior_views AS
      SELECT s.user_id,s.session_id,s.month,count(DISTINCT e.product_id) products,
      count(*) FILTER(WHERE e.ts=s.first_purchase) same_second_views
      FROM purchased_sessions s LEFT JOIN e ON s.user_id=e.user_id AND s.session_id=e.session_id
       AND e.event_type='view' AND e.ts<=s.first_purchase
      GROUP BY s.user_id,s.session_id,s.month""")
    # Counts strictly earlier than purchase; same-second events remain a separate diagnostic.
    con.execute("""CREATE OR REPLACE TABLE prior_strict AS
      SELECT s.user_id,s.session_id,s.month,count(DISTINCT e.product_id) products
      FROM purchased_sessions s LEFT JOIN e ON s.user_id=e.user_id AND s.session_id=e.session_id
       AND e.event_type='view' AND e.ts<s.first_purchase
      GROUP BY s.user_id,s.session_id,s.month""")
    result['browsing'] = distribution(con,'prior_strict','products',[0,1,3,5,10,20])
    result['sessionDiagnostics'] = rows(con, """SELECT CASE WHEN grouping(month)=1 THEN 'All' ELSE month END period,
      count(*) buyer_sessions,count(*) FILTER(WHERE same_second_views>0) same_second_sessions
      FROM prior_views GROUP BY GROUPING SETS ((month),())""")
    log('Full period: product-to-brand and category consistency')
    con.execute("""CREATE OR REPLACE TABLE product_labels AS SELECT product_id,
      count(DISTINCT brand) brands,count(DISTINCT category_code) categories
      FROM e WHERE product_id IS NOT NULL GROUP BY 1""")
    result['productConsistency'] = rows(con, """SELECT 'brand' field,least(brands,2) labels,count(*) n FROM product_labels GROUP BY 1,2
      UNION ALL SELECT 'category' field,least(categories,2) labels,count(*) n FROM product_labels GROUP BY 1,2""")
    result['populationTotals'] = rows(con, """SELECT (SELECT count(*) FROM user_start) users,
      (SELECT count(*) FROM sessions) sessions,(SELECT count(*) FROM purchased_sessions) buyer_sessions,
      (SELECT count(*) FROM product_labels) products""")[0]
    con.execute('CHECKPOINT')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=CACHE)
    parser.add_argument('--wait',action='store_true')
    args=parser.parse_args()
    cache=args.cache
    bundles=[]
    profiles=[]
    for month in MONTHS:
        marker=cache/'profiles'/f'{month}.json'
        while not marker.exists():
            if not args.wait:
                raise RuntimeError('Complete source required: '+month)
            time.sleep(10)
        profile=json.loads(marker.read_text())
        profiles.append(profile)
        period=datetime.strptime(month,'%Y-%b').strftime('%Y-%m')
        saved=cache/'aggregates'/f'v{VERSION}-{period}.json'
        if saved.exists():
            log(period+': reusing completed aggregate checkpoint')
            bundle=json.loads(saved.read_text())
        else:
            con=connect(cache)
            define_events(con,[cache/'events'/f'{month}.parquet'])
            if con.execute('SELECT count(*) FROM raw').fetchone()[0]!=profile['rows']:
                raise AssertionError('Row count mismatch '+month)
            bundle=summarize(con,period)
            con.close()
            write_json(saved,bundle)
        bundles.append(bundle)
    disk_guard(cache)
    con=connect(cache,cache/'eda.duckdb')
    define_events(con,[cache/'events'/f'{m}.parquet' for m in MONTHS])
    saved=cache/'aggregates'/f'v{VERSION}-All.json'
    if saved.exists():
        all_bundle=json.loads(saved.read_text())
    else:
        all_bundle=summarize(con,'All',daily=False)
        write_json(saved,all_bundle)
    bundles.append(all_bundle)
    saved=cache/'aggregates'/f'v{VERSION}-population.json'
    if saved.exists():
        people=json.loads(saved.read_text())
    else:
        people=population(con,cache)
        write_json(saved,people)
    con.close()
    output={'version':VERSION,'generatedAt':datetime.now(timezone.utc).isoformat(),
            'source':'REES46 / Kaggle','period':'October 2019–April 2020','profiles':profiles,
            'months':[datetime.strptime(m,'%Y-%b').strftime('%Y-%m') for m in MONTHS],
            'priceLabels':PRICE_LABELS,**people}
    for key in ['summary','daily','clock','brands','concentration','taxonomy','priceBins','missingByEvent']:
        output[key]=[r for b in bundles for r in b.get(key,[])]
    # Clock counts are additive; distinct users, medians and cohort rates are not.
    combined=defaultdict(lambda:{'events':0,'views':0,'carts':0,'purchases':0})
    for r in output['clock']:
        key=(r['category'],r['weekday'],r['hour'])
        for metric in ['events','views','carts','purchases']:
            combined[key][metric]+=r[metric]
    output['clock'].extend({'period':'All','category':c,'weekday':d,'hour':h,**v} for (c,d,h),v in combined.items())
    output['categories']=[r['category'] for r in sorted(all_bundle['summary'],key=lambda r:-r['events']) if r['category']!='All']
    write_json(ROOT/'data/eda.json',output)
    (ROOT/'data/eda.js').write_text('window.EDA_DATA='+json.dumps(output,separators=(',',':'),allow_nan=False)+';\n')
    log(f'COMPLETE: {sum(p["rows"] for p in profiles):,} source events; {len(output["categories"])} top-level category labels.')


if __name__=='__main__':
    main()
