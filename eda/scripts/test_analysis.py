"""Small independently countable records test the full aggregation pipeline."""
import tempfile
from pathlib import Path
import unittest

from analyze import connect, define_events, population, summarize


class AggregationTests(unittest.TestCase):
    def test_grains_prices_cohorts_and_strict_browsing(self):
        with tempfile.TemporaryDirectory() as directory:
            cache=Path(directory)
            con=connect(cache, cache/'test.duckdb')
            con.execute('CREATE TABLE fixture(ts TIMESTAMP,event_type VARCHAR,product_id BIGINT,category_id BIGINT,category_code VARCHAR,brand VARCHAR,price DOUBLE,user_id BIGINT,session_id VARCHAR)')
            data=[
                ('2019-10-01 10:00:00','view',1,1,'electronics.phone','Alpha',10,1,'s1'),
                ('2019-10-01 10:01:00','view',1,1,'electronics.phone','Alpha',10,1,'s1'),
                ('2019-10-01 10:02:00','cart',1,1,'electronics.phone','Alpha',10,1,'s1'),
                ('2019-10-01 10:03:00','purchase',1,1,'electronics.phone','Alpha',10,1,'s1'),
                ('2019-10-02 11:00:00','view',2,2,'furniture.chair',None,0,2,'s2'),
                ('2019-11-01 10:00:00','view',3,1,'electronics.phone','Beta',30,1,'s3'),
                ('2019-11-01 10:00:00','purchase',3,1,'electronics.phone','Beta',30,1,'s3'),
                ('2019-11-02 10:00:00','purchase',4,3,None,None,-10,3,'s4'),
                ('2019-11-03 10:00:00','view',1,1,'electronics.phone','Gamma',10,4,'s5'),
            ]
            con.executemany('INSERT INTO fixture VALUES (?,?,?,?,?,?,?,?,?)',data)
            parquet=cache/'fixture.parquet'
            con.execute(f"COPY fixture TO '{parquet}' (FORMAT PARQUET)")
            define_events(con,[parquet])
            result=summarize(con,'All')
            total=next(x for x in result['summary'] if x['category']=='All')
            self.assertEqual((total['events'],total['users'],total['buyers'],total['purchases']), (9,4,2,3))
            self.assertEqual(total['priced'],2)
            self.assertEqual((total['value'],total['median'],total['q25'],total['q75']), (40,20,15,25))
            self.assertEqual(sum(x['n'] for x in result['priceBins'] if x['category']=='All'),2)
            result=population(con,cache)
            self.assertEqual(result['populationTotals']['sessions'],5)
            self.assertEqual(result['populationTotals']['buyer_sessions'],3)
            cohort=next(x for x in result['cohorts'] if x['cohort']=='2019-10' and x['month']=='2019-11')
            self.assertEqual((cohort['size'],cohort['active'],cohort['everBuyers']), (2,1,1))
            self.assertFalse(any(x['cohort']=='2019-11' and x['offset']>0 for x in result['cohorts']))
            browsing={x['bin']:x['n'] for x in result['browsing'] if x['period']=='All'}
            self.assertEqual(browsing,{0:2,1:1})
            ties=next(x for x in result['sessionDiagnostics'] if x['period']=='All')
            self.assertEqual(ties['same_second_sessions'],1)
            repeated=next(x for x in result['buyerFrequency'] if x['period']=='All' and x['bin']==1)
            self.assertEqual(repeated['n'],1)
            self.assertEqual(sum(x['n'] for x in result['buyerFrequency'] if x['period']=='All'),2)
            self.assertEqual(len({(x['period'],x['bin']) for x in result['buyerFrequency']}),len(result['buyerFrequency']))
            brands=next(x for x in result['productConsistency'] if x['field']=='brand' and x['labels']==2)
            self.assertEqual(brands['n'],1)
            con.close()


if __name__=='__main__':
    unittest.main()
