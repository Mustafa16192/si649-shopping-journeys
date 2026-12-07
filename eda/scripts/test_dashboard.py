"""Exercise real browser filters, exports, empty states and accessible chart alternatives."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
QA=ROOT/'qa'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',help='Test a deployed copy instead of starting a local server')
    args=parser.parse_args()
    QA.mkdir(exist_ok=True)
    data=json.loads((ROOT/'data/eda.json').read_text())
    expected={(r['period'],r['category']):r for r in data['summary']}
    server=None
    if args.url:
        url=args.url
    else:
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=str(ROOT.parent)))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        url=f'http://127.0.0.1:{server.server_port}/eda/'
    errors=[];failures=[];checks=[]
    def check(name,result):
        assert result,name
        checks.append(name)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch()
            page=browser.new_page(viewport={'width':1440,'height':1000},accept_downloads=True)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('requestfailed',lambda r:failures.append(r.url))
            page.goto(url,wait_until='networkidle')
            page.wait_for_selector('html[data-ready="true"]')
            def section(name):
                page.locator(f'button[data-section="{name}"]').click()
            def metric(period,category):
                row=expected.get((period,category),{'events':0})
                check(period+' '+category+' metric',page.locator('.metric strong').first.inner_text()==format(row['events'],','))
            def chart_geometry(label):
                invalid=page.locator('.chart svg').evaluate_all("els => els.flatMap(s=>[...s.querySelectorAll('*')]).filter(e=>[...e.attributes].some(a=>/^(x|y|x1|x2|y1|y2|width|height|cx|cy|r|d|transform)$/.test(a.name)&&/NaN|Infinity|undefined/.test(a.value))).length")
                check(label+' valid SVG coordinates',invalid==0)
                check(label+' no page overflow',page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'))
            for name,count in [('overview',4),('calendar',3),('products',5),('prices',5),('sessions',5),('cohorts',4),('quality',5),('journeys',7),('all',38)]:
                section(name)
                check(name+' view count',page.locator('.card').count()==count)
                chart_geometry(name)
                check(name+' all have data alternatives',page.locator('.card .download').count()==count)
                if name!='all':
                    page.locator('#main').screenshot(path=str(QA/f'{name}-1440.png'))
            check('Thirty-seven SVG charts and one count matrix',page.locator('.card svg').count()==37)
            check('All design rationales',page.locator('.card details summary').filter(has_text='What / why / how').count()==38)
            # Assert the missing future is shown differently from an observed zero.
            check('Cohort future cells remain unobserved',page.locator('#v23 rect.cell > title').filter(has_text='Not observed').count()==21)
            # Match exact source-derived metrics under combined filters, including absent categories.
            section('overview')
            for period in data['months']:
                page.select_option('#period',period)
                for category in ['All','electronics','medicine','Unknown']:
                    page.select_option('#category',category)
                    metric(period,category)
                    chart_geometry(period+' '+category)
            page.select_option('#period','2019-10');page.select_option('#category','electronics')
            section('all');chart_geometry('all filtered')
            # Both alternate units must produce a changed rendered plot.
            section('overview');before=page.locator('#v02 svg').inner_html()
            page.get_by_label('Event mix units').select_option('count')
            check('Count/share interaction changes marks',page.locator('#v02 svg').inner_html()!=before)
            before=page.locator('#v01 svg').inner_html();page.select_option('#activity','purchases')
            check('Traffic measure changes daily plot',page.locator('#v01 svg').inner_html()!=before)
            section('prices');before=page.locator('#v13 svg').inner_html()
            page.get_by_label('Brand ranking measure').select_option('value')
            check('Brand ranking switches measure',page.locator('#v13 svg').inner_html()!=before)
            section('sessions');before=page.locator('#v20 svg').inner_html()
            page.get_by_label('Session duration scale').select_option('linear')
            check('Duration scale changes interval geometry',page.locator('#v20 svg').inner_html()!=before)
            page.get_by_label('Session duration scale').select_option('log')
            section('products');page.get_by_role('button',name='Focus Electronics',exact=True).focus();page.keyboard.press('Enter')
            check('Keyboard category selection',page.locator('#category').input_value()=='electronics')
            page.locator('#reset').click();metric('All','All')
            check('Reset clears all global filters',all(page.locator('#'+k).input_value()==v for k,v in [('period','All'),('category','All'),('activity','events')]))
            section('overview')
            page.locator('#v01 details').last.locator('summary').click()
            with page.expect_download() as pending:
                page.locator('#v01 .download').click()
            download=pending.value;path=QA/'download.csv';download.save_as(path)
            text=path.read_text()
            check('CSV all 213 daily records',len(text.splitlines())==214 and '2019-10-01' in text and '2020-04-30' in text)
            check('No event-level identifiers in export','user_id' not in text and 'session_id' not in text)
            page.locator('#v01 details').last.locator('summary').click()
            # Locally bundled axe is a QA dependency, never a deployed runtime dependency.
            axe=ROOT.parent/'qa/axe.min.js'
            if axe.exists():
                section('all');page.add_script_tag(path=str(axe))
                result=page.evaluate("async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});return r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))}")
                (QA/'accessibility.json').write_text(json.dumps(result,indent=2))
                check('No WCAG A/AA axe violations',len(result)==0)
            for width in [768,390]:
                page.set_viewport_size({'width':width,'height':900})
                page.wait_for_timeout(250)
                for name in ['overview','calendar','products','prices','sessions','cohorts','quality','journeys']:
                    section(name);chart_geometry(name+' '+str(width))
                section('cohorts');page.locator('#main').screenshot(path=str(QA/f'cohorts-{width}.png'))
                section('overview');page.screenshot(path=str(QA/f'page-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':1000})
            page.wait_for_timeout(250)
            section('journeys');page.locator('#reset').click()
            journeys=json.loads((ROOT/'data/journeys.json').read_text())
            target=next(r for r in journeys['summary'] if r['period']=='All' and r['category']=='All')
            check('Journey metrics use their own denominator',page.locator('.metric strong').first.inner_text()==format(target['viewers'],','))
            page.select_option('#period','2019-10');page.select_option('#category','electronics')
            before=page.locator('#v32 svg').inner_html()
            page.get_by_label('Purchase curve denominator').select_option('buyers')
            check('Buyer-only denominator changes curve',page.locator('#v32 svg').inner_html()!=before)
            page.get_by_label('Journey comparison cohort').select_option('2020-04')
            check('Two labeled comparison cohorts',page.locator('#v32 .legend span').count()==2)
            vertical_ticks=page.locator('#v32 .grid .tick text').all_text_contents()
            page.get_by_label('Journey time window').select_option('hour')
            check('First-hour view uses minutes','Minutes after first observed view' in page.locator('#v32 svg').text_content())
            check('Time zoom keeps the vertical scale',page.locator('#v32 .grid .tick text').all_text_contents()==vertical_ticks)
            before=page.locator('#v36 svg').inner_html()
            page.get_by_label('Transition matrix measure').select_option('count')
            check('Transition count/share switch changes encoding',page.locator('#v36 svg').inner_html()!=before)
            page.get_by_label('Sensitivity outcome').select_option('median')
            check('Sensitivity hours are labeled','Median elapsed hours' in page.locator('#v38 svg').text_content())
            chart_geometry('Journey controls combined')
            absent=next(((m,c) for m in data['months'] for c in data['categories'] if not any(r['period']==m and r['category']==c for r in journeys['summary'])),None)
            if absent:
                page.select_option('#period',absent[0]);page.select_option('#category',absent[1])
                check('Empty journey cohort has explicit state',page.locator('#v32 .empty').count()==1)
                check('Empty journey denominator is zero',page.locator('.metric strong').first.inner_text()=='0')
                chart_geometry('Empty journey cohort')
            page.locator('#reset').click()
            page.get_by_label('Journey comparison cohort').select_option('none')
            page.get_by_label('Purchase curve denominator').select_option('viewers')
            page.get_by_label('Journey time window').select_option('week')
            page.get_by_label('Transition matrix measure').select_option('share')
            page.get_by_label('Sensitivity outcome').select_option('reach')
            page.locator('#v32 details').last.locator('summary').click()
            with page.expect_download() as pending:
                page.locator('#v32 .download').click()
            journey_csv=QA/'journey-download.csv';pending.value.save_as(journey_csv)
            csv_text=journey_csv.read_text()
            check('Journey CSV has all 16 timing landmarks',len(csv_text.splitlines())==17)
            check('Journey CSV uses the eligible-user denominator',str(target['viewers']) in csv_text and str(target['buyers']) in csv_text)
            check('Journey export contains no event identifiers','user_id' not in csv_text and 'session_id' not in csv_text)
            page.locator('#v32 details').last.locator('summary').click()
            page.locator('#main').screenshot(path=str(QA/'journeys-1440.png'))
            page.set_viewport_size({'width':390,'height':900});page.wait_for_timeout(250)
            chart_geometry('Journey mobile controls')
            page.locator('#v32').screenshot(path=str(QA/'journey-timing-390.png'))
            check('No runtime exceptions',not errors)
            check('No failed network requests',not failures)
            browser.close()
    finally:
        if server:server.shutdown()
    report={'url':url,'passed':len(checks),'errors':errors,'failedRequests':failures,'checks':checks}
    (QA/('browser-live.json' if args.url else 'browser-local.json')).write_text(json.dumps(report,indent=2)+'\n')
    print(f'PASS: {len(checks)} browser assertions, no runtime errors, desktop/tablet/mobile layouts and CSV export verified.')


if __name__=='__main__':
    main()
