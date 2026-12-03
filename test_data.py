import json
from pathlib import Path
import unittest
from export_data import validate, bucket
from build import build, timing_groups

ROOT=Path(__file__).parent


class ArticleDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data=json.loads((ROOT/'data/aggregates.json').read_text())
        cls.c={c['id']:c for c in cls.data['categories']}

    def test_aggregate_integrity(self):
        validate(self.data)
        for c in self.c.values():
            for hour in range(169):
                self.assertEqual(sum(c['hours'][:hour]),c['cumulative'][hour])

    def test_boundary_inclusion(self):
        for seconds,width,expected in [(1,60,0),(60,60,0),(61,60,1),(3600,3600,0),(3601,3600,1),(604800,3600,167)]:
            self.assertEqual(bucket(seconds,width),expected)
        with self.assertRaises(ValueError): bucket(0,60)
        with self.assertRaises(ValueError): bucket(-1,60)

    def test_published_findings(self):
        e,f=self.c['electronics'],self.c['furniture']
        self.assertEqual(f['buyers'],9039)
        self.assertEqual(f['later'],4424)
        self.assertEqual(round(100*f['later']/f['buyers'],1),48.9)
        self.assertEqual(round(e['meanHours'],2),17.13)
        self.assertEqual(round(e['medianHours']*60,2),7.77)
        self.assertEqual(round(100*e['hours'][0]/e['buyers'],1),68.1)
        self.assertEqual(round(100*(e['buyers']-e['cumulative'][24])/e['buyers'],1),19.5)

    def test_zoom_keeps_denominator(self):
        for c in self.c.values():
            visible=sum(c['minutes'])
            omitted=c['buyers']-visible
            self.assertEqual(visible+omitted,c['buyers'])
            self.assertGreater(omitted,0)

    def test_time_groups_are_exhaustive(self):
        for c in self.c.values():
            groups=timing_groups(c)
            self.assertEqual(sum(n for _,n in groups),c['buyers'])
            self.assertEqual(groups[0][1],sum(c['minutes']))
            self.assertEqual(groups[2][1]+groups[3][1],c['buyers']-c['buyers24'])
            self.assertTrue(all(n>=0 for _,n in groups))

    def test_denominator_switch_preserves_counts(self):
        for c in self.c.values():
            self.assertEqual(c['initial']+c['later'],c['buyers'])
            self.assertEqual(c['initial']+c['later']+(c['viewers']-c['buyers']),c['viewers'])
        f=self.c['furniture']
        self.assertEqual(round(100*f['later']/f['viewers'],2),1.11)

    def test_generated_copy(self):
        build()
        html=(ROOT/'index.html').read_text()
        self.assertNotIn('{{',html)
        self.assertNotIn('\u2014',html)
        for text in ['48.9%','109,947','17.13 hours','7.77 minutes','68.1%','19.5%','2.26%','9.69%']:
            self.assertIn(text,html)
        self.assertNotIn('src="https://',html)
        self.assertNotIn('user_id',html)

    def test_reject_invalid_or_empty_data(self):
        bad={'categories':[]}
        with self.assertRaises(AssertionError):validate(bad)
        bad=json.loads(json.dumps(self.data));bad['categories'][0]['hours'][0]+=1
        with self.assertRaises(AssertionError):validate(bad)


if __name__=='__main__':unittest.main()
