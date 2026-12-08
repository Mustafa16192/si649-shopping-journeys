"""Verify published and offline controls against the anonymized storewide cohort."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent

def check(url):
    data = json.loads((ROOT / 'data/store.json').read_text())
    lookup = {(r['cat'],r['month'],r['path']): r for r in data['paths']}
    with sync_playwright() as tools:
        browser = tools.chromium.launch()
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_selector('html[data-ready=true]')
        assert page.locator('figure').count() == 4
        sales=json.loads((ROOT/'data/sales.json').read_text())
        totals={r['cat']:r for r in sales if r['month']=='All'}
        assert page.locator('#sales-chart button').count()==7
        for cat,r in totals.items():
            page.select_option('#sales-cat',cat)
            assert page.locator('#sales-value').inner_text()==f"{r['sales']:,.2f}"
            assert page.locator('#sales-orders').inner_text()==f"{r['orders']:,}"
        page.click('#compare-sales')
        assert page.locator('#sales-chart button').count()==14
        page.locator('#sales-chart button').first.click()
        assert page.locator('#sales-cat').input_value()!='All'
        page.click('#monthly-sales')
        page.locator('#sales-chart button').first.click()
        assert 'Oct 2019' in page.locator('#sales-note').inner_text()
        assert page.locator('#ranks button').count() == 14
        assert '20.8%' in page.locator('#compare-note').inner_text()
        assert '196,185 of 570,225' in page.locator('#end-note').inner_text()
        page.select_option('#rank','count')
        page.locator('#ranks button').first.click()
        assert page.locator('#department').input_value() != 'All'
        page.select_option('#metric','buy')
        page.locator('#comparison button').nth(1).click()
        assert page.locator('#branch').input_value() == 'other'
        results = page.evaluate("""() => {
          const out=[];
          function update(id,val){const s=document.getElementById(id);s.value=val;s.dispatchEvent(new Event('change'))}
          for(const c of document.querySelectorAll('#out-dept option')){
            update('out-dept',c.value);
            for(const m of document.querySelectorAll('#out-month option')){
              update('out-month',m.value);
              for(const p of document.querySelectorAll('#branch option')){
                update('branch',p.value);
                out.push([c.value,m.value,p.value,Array.from(document.querySelectorAll('#purchase-flow path'),x=>+x.dataset.count)]);
              }
            }
          }
          return out;
        }""")
        for c,m,p,widths in results:
            r=lookup.get((c,m,p),dict(n=0,buy=0,same=0))
            assert widths==[v for v in [r['n']-r['buy'],r['buy'],r['same'],r['buy']-r['same']] if v],(c,m,p)
        for width in (320,390,768,1280):
            page.set_viewport_size({'width':width,'height':800})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),width
        if url.startswith('http') and (ROOT/'qa/axe.min.js').exists():
            page.add_script_tag(path=str(ROOT/'qa/axe.min.js'))
            violations=page.evaluate("async()=> (await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(x=>[x.id,x.nodes.map(n=>n.target)])")
            assert not violations,violations
        assert not errors,errors
        static=browser.new_context(java_script_enabled=False).new_page()
        static.goto(url)
        assert '196,185 of 570,225' in static.locator('#end-note').inner_text()
        assert static.locator('#department').is_disabled()
        browser.close()
        print(f'Passed default figures, linked controls, {len(results)} outcome selections, mobile widths and static fallback.')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--url',default=(ROOT/'index.html').as_uri())
    check(parser.parse_args().url)
