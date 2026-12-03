"""Real Chrome layout, interaction, accessibility, privacy and fallback checks."""
import argparse
import json
import functools
import http.server
import threading
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect
from build import build

ROOT=Path(__file__).parent
QA=ROOT/'qa'
URL=(ROOT/'index.html').as_uri()


def ready(page):
    page.goto(URL,wait_until='load',timeout=120000)
    expect(page.locator('html')).to_have_attribute('data-ready','true',timeout=45000)
    page.evaluate('document.fonts.ready')


def no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Horizontal page overflow'
    assert page.locator('h1').count()==1


def run(preview=False):
    QA.mkdir(exist_ok=True)
    results={'viewports':[], 'errors':[], 'external_requests':[], 'checks':[]}
    expect.set_options(timeout=30000)
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True)
        for width in [1440,390,768]:
            context=browser.new_context(viewport={'width':width,'height':1000},reduced_motion='reduce')
            page=context.new_page()
            page.on('pageerror',lambda err:results['errors'].append(str(err)))
            page.on('request',lambda req:results['external_requests'].append(req.url) if req.url.startswith(('https://','http://')) else None)
            ready(page);no_overflow(page)
            page.screenshot(path=str(QA/f'page-{width}.png'),full_page=True)
            page.screenshot(path=str(QA/f'opening-{width}.png'))
            for key in ['returns','curve','distribution']:
                page.locator(f'figure[aria-labelledby="{key}-title"]').screenshot(path=str(QA/f'{key}-{width}.png'))
            # Bake no-JavaScript defaults from the actual D3-rendered graphics.
            if width in [1440,390]:
                suffix='wide' if width==1440 else 'narrow'
                for key in ['curve','distribution','timing-groups']:
                    markup=page.locator(f'#{key}-chart svg').evaluate('(el)=>el.outerHTML')
                    markup=markup.replace(f'{key}-chart-',f'{key}-{suffix}-')
                    (ROOT/'assets'/f'{key}-{suffix}.svg').write_text(markup)
            results['viewports'].append(width)
            print(f'Captured and checked {width}px.',flush=True)
            context.close()
        build()
        if preview:
            browser.close()
            return
        context=browser.new_context(viewport={'width':1440,'height':1000},reduced_motion='reduce')
        page=context.new_page()
        page.on('pageerror',lambda err:results['errors'].append(str(err)))
        ready(page)
        page.get_by_role('button',name='Select Electronics',exact=True).click()
        expect(page.locator('#return-detail')).to_contain_text('109,947 of 273,899')
        page.get_by_role('button',name='Select Furniture',exact=True).focus()
        page.keyboard.press('Enter')
        expect(page.locator('#return-detail')).to_contain_text('4,424 of 9,039')
        results['checks'].append('category selection by click and keyboard')
        page.get_by_role('button',name='All viewers',exact=True).click()
        expect(page.locator('#return-detail .detail-number')).to_contain_text('1.11')
        expect(page.locator('#return-detail')).to_contain_text('4,424 of 399,879')
        expect(page.locator('#no-purchase-key')).to_be_visible()
        for row in page.locator('[data-category]').all():
            widths=row.locator('.bar-segment').evaluate_all('(els)=>els.map(el=>parseFloat(el.style.width))')
            # CSSOM rounds serialized percentages; integer counts are tested exactly.
            assert abs(sum(widths)-100)<1e-4, widths
        page.locator('figure[aria-labelledby="returns-title"]').screenshot(path=str(QA/'all-viewers-1440.png'))
        page.get_by_role('button',name='Only buyers',exact=True).focus()
        page.keyboard.press('Enter')
        expect(page.locator('#return-detail .detail-number')).to_contain_text('48.9')
        expect(page.locator('#no-purchase-key')).to_be_hidden()
        assert page.locator('#return-bars').get_attribute('aria-pressed') is None
        results['checks'].append('denominator switch preserves counts, totals and selected category')
        print('Category selection and keyboard checks passed.',flush=True)
        for name,hours in [('1 day',24),('3 days',72),('7 days',168)]:
            page.get_by_role('button',name=name,exact=True).click()
            expect(page.locator('#elapsed-hours')).to_have_value(str(hours))
            expect(page.locator('#elapsed-label')).to_have_text(name)
        page.locator('#elapsed-hours').focus();page.keyboard.press('ArrowLeft')
        expect(page.locator('#elapsed-hours')).to_have_value('167')
        expect(page.locator('#elapsed-label')).to_have_text('167 hours')
        page.get_by_role('button',name='7 days',exact=True).click()
        expect(page.locator('#curve-readout')).to_contain_text('9.69%')
        expect(page.locator('#curve-readout')).to_contain_text('2.26%')
        results['checks'].append('hourly control, shortcuts and exact endpoint readouts')
        page.get_by_label('Category A',exact=True).select_option('apparel')
        page.get_by_label('Category B',exact=True).select_option('computers')
        expect(page.locator('#curve-readout')).to_contain_text('1.70%')
        expect(page.locator('#curve-readout')).to_contain_text('5.24%')
        assert page.locator('#category-b option[value="apparel"]').is_disabled()
        results['checks'].append('category pair controls and duplicate-category prevention')
        expect(page.locator('#early-description')).to_contain_text('31.9%')
        expect(page.locator('#distribution-detail')).to_contain_text('mean falls beyond the first-hour close-up')
        expect(page.locator('#distribution-chart .histogram-bar')).to_have_count(60)
        expect(page.locator('#timing-groups-chart .time-group-bar')).to_have_count(4)
        assert page.locator('#distribution-chart .marker-label').all_text_contents()==['Median: 7.77 min']
        page.locator('#distribution-chart').screenshot(path=str(QA/'first-hour-electronics.png'))
        page.get_by_label('Product category',exact=True).select_option('furniture')
        expect(page.locator('#timing-summary')).to_contain_text('9,039 buyers')
        expect(page.locator('#distribution-detail')).to_contain_text('58.7%')
        results['checks'].append('first-hour close-up, category change, fixed denominator and off-screen mean')
        y_ticks=page.locator('#distribution-chart .grid .tick text').all_text_contents()
        data=json.loads((ROOT/'data/aggregates.json').read_text())
        for key in ['electronics','appliances','apparel','computers','furniture']:
            page.get_by_label('Product category',exact=True).select_option(key)
            expect(page.locator('#distribution-chart .histogram-bar')).to_have_count(60)
            expect(page.locator('#timing-groups-chart .time-group-bar')).to_have_count(4)
            counts=page.locator('#timing-groups-chart .time-group-bar').evaluate_all('(els)=>els.map(el=>+el.dataset.count)')
            c=next(c for c in data['categories'] if c['id']==key)
            assert sum(counts)==c['buyers']
            assert counts[0]==sum(c['minutes'])
            assert page.locator('#distribution-chart .grid .tick text').all_text_contents()==y_ticks
            assert not page.locator('#distribution-chart').evaluate('(el)=>el.innerHTML.includes("NaN")')
        results['checks'].append('all time groups reconcile to buyers; minute axis is fixed across categories')
        print('Comparison and distribution controls passed.',flush=True)
        # axe is a test dependency only, never part of the shipped page.
        axe_path=QA/'axe.min.js'
        if not axe_path.exists():
            with urlopen('https://cdn.jsdelivr.net/npm/axe-core@4.10.3/axe.min.js',timeout=45) as response:
                axe_path.write_bytes(response.read())
        page.add_script_tag(path=str(axe_path))
        audit=page.evaluate('async()=>await axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa"]}})')
        results['axe_violations']=[{'id':v['id'],'impact':v['impact'],'description':v['description'],'nodes':[n['target'] for n in v['nodes']]} for v in audit['violations']]
        print(f'Accessibility scan: {len(results["axe_violations"])} violations.',flush=True)
        if results['axe_violations']:
            print(json.dumps(results['axe_violations'],indent=2),flush=True)
        # Desktop 200% page zoom equivalent: halve CSS viewport, retaining font sizes.
        page.set_viewport_size({'width':720,'height':500});no_overflow(page)
        page.screenshot(path=str(QA/'zoom-200-equivalent.png'),full_page=True)
        assert page.evaluate('getComputedStyle(document.documentElement).scrollBehavior')=='auto'
        results['checks'].append('reduced motion and 200%-equivalent reflow')
        context.close()
        for width in [390,1440]:
            context=browser.new_context(viewport={'width':width,'height':1000},java_script_enabled=False)
            page=context.new_page();page.goto(URL,wait_until='load',timeout=120000)
            no_overflow(page)
            expect(page.locator('#script-status')).to_be_visible()
            expect(page.locator('#curve-chart svg:visible')).to_have_count(1)
            expect(page.locator('#distribution-chart svg:visible')).to_have_count(1)
            expect(page.locator('#timing-groups-chart svg:visible')).to_have_count(1)
            assert page.get_by_label('Category A',exact=True).is_disabled()
            page.screenshot(path=str(QA/f'no-js-{width}.png'),full_page=True)
            context.close()
        results['checks'].append('mobile and desktop no-JavaScript defaults')
        context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        page=context.new_page();ready(page)
        page.get_by_role('button',name='All viewers',exact=True).tap()
        expect(page.locator('#distribution-chart .histogram-bar')).to_have_count(60)
        page.get_by_role('button',name='Select Appliances',exact=True).tap()
        expect(page.locator('#return-detail')).to_contain_text('34,653 of 993,648')
        context.close();results['checks'].append('touch interaction')
        # Verify relative URLs when hosted under a project subdirectory.
        class QuietHandler(http.server.SimpleHTTPRequestHandler):
            def log_message(self,*args):pass
        server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=str(ROOT.parent)))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        context=browser.new_context(viewport={'width':1100,'height':900})
        page=context.new_page();bad_responses=[]
        page.on('response',lambda response:bad_responses.append(response.url) if response.status>=400 else None)
        page.goto(f'http://127.0.0.1:{server.server_port}/article/',wait_until='load',timeout=120000)
        expect(page.locator('html')).to_have_attribute('data-ready','true')
        page.get_by_label('Product category',exact=True).select_option('apparel')
        expect(page.locator('#bin-note')).to_contain_text('fixed vertical scale')
        assert not bad_responses,bad_responses
        results['article_prose_word_count']=page.locator('.prose').evaluate_all('(els)=>els.map(el=>el.innerText).join(" ").split(/\\s+/).filter(Boolean).length')
        context.close();server.shutdown();server.server_close();thread.join(timeout=3)
        results['checks'].append('HTTP project-subdirectory loading with no missing resources')
        browser.close()
    resources=['index.html','styles.css','app.js','data/aggregates.js','assets/d3.v7.9.0.min.js','assets/newsreader.css','assets/source-sans.css','assets/newsreader.ttf','assets/source-sans.ttf','assets/favicon.svg']
    results['initial_payload_bytes']=sum((ROOT/name).stat().st_size for name in resources)
    (QA/'browser-results.json').write_text(json.dumps(results,indent=2)+'\n')
    print(json.dumps(results,indent=2),flush=True)
    assert not results['errors']
    assert not results['external_requests']
    assert not results['axe_violations']
    assert results['initial_payload_bytes']<2_000_000


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--preview',action='store_true')
    run(parser.parse_args().preview)
