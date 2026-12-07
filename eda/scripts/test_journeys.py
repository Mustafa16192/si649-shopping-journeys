"""Hand-counted boundary, identity, timestamp-tie and denominator scenarios."""
from pathlib import Path
import tempfile
import unittest

from analyze import connect, define_events, population
from journeys import build, summarize_journeys


class JourneyTests(unittest.TestCase):
    def test_fixed_window_and_separate_price_population(self):
        with tempfile.TemporaryDirectory() as directory:
            cache=Path(directory);con=connect(cache,cache/'fixture.duckdb')
            con.execute('CREATE TABLE fixture(ts TIMESTAMP,event_type VARCHAR,product_id BIGINT,category_id BIGINT,category_code VARCHAR,brand VARCHAR,price DOUBLE,user_id BIGINT,session_id VARCHAR)')
            data=[]
            def event(user,date,kind='view',product=1,session='a',price=100,category='electronics.phone',brand='A'):
                data.append((date,kind,product,1,category,brand,price,user,session))
            event(1,'2019-10-01 00:00:00')
            event(1,'2019-10-01 01:00:00',product=2)
            event(1,'2019-10-01 02:00:00','cart')
            event(1,'2019-10-03 00:00:00','purchase',session='b')
            event(2,'2019-10-05 00:00:00',product=3,price=200)
            event(2,'2019-10-05 00:00:00','purchase',product=3,price=200)
            event(3,'2019-10-10 00:00:00',product=4,price=50)
            event(3,'2019-10-17 00:00:00','purchase',product=4,price=50)
            event(4,'2019-11-25 12:00:00')
            event(5,'2019-11-24 00:00:00',product=5)
            event(5,'2019-11-30 23:59:59','purchase',product=5)
            event(6,'2019-10-12 00:00:00',product=6,price=30,session='x')
            event(6,'2019-10-12 00:00:00',product=7,price=40,session='y')
            event(6,'2019-10-13 00:00:00','purchase',product=6,price=30,session='z')
            event(7,'2019-10-08 00:00:00',product=8)
            event(7,'2019-10-09 00:00:00','purchase',product=8,category='furniture.chair')
            event(8,'2019-10-20 00:00:00',product=9,category=None,brand=None,price=80,session=None)
            event(8,'2019-10-21 00:00:00','purchase',product=9,category=None,brand=None,price=80,session=None)
            con.executemany('INSERT INTO fixture VALUES (?,?,?,?,?,?,?,?,?)',data)
            file=cache/'data.parquet';con.execute(f"COPY fixture TO '{file}' (FORMAT PARQUET)")
            define_events(con,[file]);population(con,cache)
            build(con,'2019-12-01 00:00:00',['2019-10-02'])
            result=summarize_journeys(con)
            overall=next(r for r in result['summary'] if r['period']=='All' and r['category']=='All')
            self.assertEqual((overall['viewers'],overall['buyers'],overall['comparable_viewers'],overall['comparable_buyers'],overall['initial_buyers']),(7,6,5,4,3))
            self.assertEqual(overall['zero_delay_buyers'],1)
            self.assertEqual(overall['price_eligible'],6)
            self.assertEqual(con.execute('SELECT first_purchase FROM j_metrics WHERE user_id=3 AND category=\'All\'').fetchone()[0],None)
            self.assertEqual(con.execute('SELECT count(*) FROM j_metrics WHERE user_id=4').fetchone()[0],0)
            # A label change cannot erase an exact-product price outcome.
            row=con.execute("SELECT first_purchase,same_product_purchase,stable_product FROM j_metrics WHERE user_id=7 AND category='electronics'").fetchone()
            self.assertIsNone(row[0]);self.assertIsNotNone(row[1]);self.assertFalse(row[2])
            curves=[r for r in result['curves'] if r['period']=='All' and r['category']=='All']
            self.assertEqual((curves[0]['buyersBy'],curves[-1]['buyersBy']),(1,6))
            self.assertTrue(all(a['buyersBy']<=b['buyersBy'] for a,b in zip(curves,curves[1:])))
            coverage=next(r for r in result['visitCoverage'] if r['period']=='All' and r['category']=='All')
            self.assertEqual((coverage['buyers'],coverage['included'],coverage['missing_ids']),(6,5,1))
            visits={r['bin']:r['n'] for r in result['visits'] if r['period']=='All' and r['category']=='All'}
            self.assertEqual(visits,{0:3,1:1,2:1})
            transition={(r['state'],r['next_state']):r['n'] for r in result['transitions'] if r['period']=='All' and r['category']=='All'}
            self.assertEqual(transition['Simultaneous','End'],1)
            self.assertEqual(sum(n for (a,b),n in transition.items() if b=='End'),7)
            self.assertGreater(transition['View','View'],0)
            sensitive={r['variant']:r for r in result['sensitivity'] if r['period']=='All' and r['category']=='All'}
            self.assertEqual(sensitive['recording']['viewers'],6)
            self.assertEqual(sensitive['known']['viewers'],6)
            self.assertEqual(sensitive['sessions']['viewers'],3)
            self.assertEqual(sensitive['stable']['viewers'],4)
            con.close()


if __name__=='__main__':
    unittest.main()
