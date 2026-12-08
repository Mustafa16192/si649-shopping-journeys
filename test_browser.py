"""Check interactive figures against their exports, plus offline and static reading."""
import argparse
import csv
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import re
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
WIDTHS = (320, 390, 768, 1280)


def load(name):
    return json.loads((ROOT / name).read_text())


# Run the exhaustive native-control changes in the page to avoid protocol round trips.
HELPERS = """
const $ = s => document.querySelector(s);
const all = s => Array.from(document.querySelectorAll(s));
const num = n => n.toLocaleString('en-US');
const money = n => n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const check = (ok, msg) => {if (!ok) throw Error(msg)};
function change(el, v) {
    el.value = v;
    check(el.value === String(v), 'Missing option '+v);
    el.dispatchEvent(new Event('change',{bubbles:true}));
}
function sameOptions(el, expected) {
    const values = Array.from(el.options,o=>o.value).sort();
    check(JSON.stringify(values)===JSON.stringify(expected.map(String).sort()), 'Wrong options: '+values);
}
"""


def exercise(page, source, script):
    return page.evaluate("data => {" + HELPERS + script + "}", source)


def main_figures(page):
    hosts = ['#sales-chart', '#sf-views', '#department-heatmap', '#department-comparison']
    actual = page.locator('figure').evaluate_all("""
        figures=>figures.map(f=>[
          f.querySelector('.figure-num')?.textContent.trim(),
          [...f.querySelectorAll('[id]')].map(el=>'#'+el.id)
        ])
    """)
    assert len(actual) == len(hosts), actual
    for i, ((number, ids), host) in enumerate(zip(actual, hosts), 1):
        assert number == f'Figure {i}' and host in ids, (number, ids, host)
    assert page.locator('#more-analyses').count() == 0


def shopping_funnel(page):
    return exercise(page, load('data/full_flow.json'), """
    const selector = $('#overview-category');
    for (const category of selector.options) {
        change(selector,category.value);
        const scoped = data.rows.filter(r => !category.value || r.category===category.value);
        const sum = predicate => scoped.filter(predicate).reduce((total,row)=>total+row.n,0);
        const counts = {
            views:sum(()=>true), cart:sum(row=>row.cart!=='noCart'),
            purchase:sum(row=>row.cart!=='noCart' && row.outcome!=='none'),
            lost:sum(row=>row.outcome==='none'),
            'view-drop':sum(row=>row.cart==='noCart' && row.outcome==='none'),
            'after-cart-drop':sum(row=>row.cart!=='noCart' && row.outcome==='none')
        };
        for (const [id,n] of Object.entries(counts)) {
            check($('#sf-'+id).textContent===num(n),category.text+' '+id);
        }
        const bypass = sum(row=>row.cart==='noCart' && row.outcome!=='none');
        check($('#sf-bypass').textContent.startsWith(num(bypass)+' shoppers'), 'Direct purchases');
        check(counts.purchase+counts.lost+bypass===counts.views,'All shoppers accounted for');
    }
    change(selector,'electronics');
    const diagram = $('#sf-sankey-chart');
    check(diagram.textContent.includes('First viewers3,114,127 · 100.0%of all first viewers'),
      'Full diagram labels the whole cohort');
    $('#sf-hide-view-only').click();
    for (const label of ['Viewers shown479,855 · 15.4%of all first viewers',
        'Cart415,335 · 13.3%of all first viewers','Purchase279,102 · 9.0%of all first viewers',
        'No purchase after cart200,753 · 48.3%of shoppers who carted'])
      check(diagram.textContent.includes(label), 'Filtered diagram labels '+label);
    $('#sf-hide-view-only').click();
    change(selector,'');
    check(!$('#sf-sankey-panel').hidden && $('#sf-funnel-panel').hidden,'Sankey shown by default');
    const showViewOnly = $('#sf-hide-view-only');
    check(!showViewOnly.checked,'All paths shown by default');
    check(!showViewOnly.disabled,'Sankey toggle is enabled after hydration');
    check(all('#sf-sankey-chart .sf-ribbon').length===5,'All paths visible');
    check($('#sf-sankey-paths').textContent.includes('51.8% of shoppers who carted'), 'Cart drop-off uses the prior stage');
    check($('#sf-sankey-paths').textContent.includes('17.3% of purchasers'), 'Purchase without a cart uses all purchases');
    showViewOnly.click();
    check(all('#sf-sankey-chart .sf-ribbon').length===4,'Only one path hidden');
    check($('#sf-sankey-chart').textContent.includes('No purchase after cart880,998'),'Post-cart drop-offs still shown');
    check($('#sf-sankey-scope').textContent.includes('1,874,066 shoppers shown'),'Filtered cohort announced');
    check(all('#sf-sankey-paths tr').map(row=>row.cells[1].textContent).join('/')==='1,702,167/880,998/821,169/171,899',
        'Filtered link counts');
    showViewOnly.click();
    check(all('#sf-sankey-chart .sf-ribbon').length===5,'All paths restored');
    $('#sf-view-funnel').click();
    check(!$('#sf-funnel-panel').hidden,'Funnel option remains available');
    $('#sf-view-sankey').click();
    return selector.options.length+' category selections';
    """)


def department_prices(page):
    source = load('data/department_prices.json')
    return exercise(page, source, """
    const select = $('#price-departments');
    const heatmap = all('#department-heatmap td button');
    check(all('#department-heatmap [data-heat="low-volume"]').length===
      data.filter(r=>r.shoppers>0 && r.shoppers<100).length,'Small groups have a separate pattern');
    check(heatmap.length === data.length, 'Every department and band has a cell');
    sameOptions(select, [...new Set(data.map(r=>r.category))]);
    const choose = values => {
        for (const option of select.options) option.selected = values.includes(option.value);
        select.dispatchEvent(new Event('change',{bubbles:true}));
    };
    check($('#department-legend').textContent==='Storewide pooled rate','Starts overall');
    check($('#comparison-detail').textContent.includes('426,369 of 1,269,293'), 'Weighted overall rate');
    for (const metric of ['buyers','any_buyers']) {
        $(metric === 'buyers' ? '#price-same' : '#price-any').click();
        for (const category of [...select.options].map(o=>o.value)) {
            choose([category]);
            const rows = all('#department-price-table tbody tr');
            for (const record of data.filter(r=>r.category===category)) {
                check(record.buyers<=record.any_buyers && record.any_buyers<=record.shoppers, 'Nested counts');
                const text = rows[record.band].cells[1].textContent;
                check(record.shoppers ? text.includes(num(record[metric])+' of '+num(record.shoppers)) :
                    text === 'No eligible shoppers', category+' '+metric+' '+record.band);
            }
        }
    }
    choose(['electronics','furniture','apparel']);
    check(all('#department-comparison path[data-series]').length===3,'Three distinct lines');
    choose([...select.options].map(option=>option.value));
    check(all('#department-comparison path[data-series]').length===select.options.length,'All selected categories are plotted');
    $('#department-legend button').click();
    check(all('#department-comparison .dp-muted').length===select.options.length-1,'Legend brings one series forward');
    choose([]);
    check($('#comparison-detail').textContent.includes('559,240 of 1,269,293'), 'Clearing restores pooled any-item rate');
    const pooled = $('#comparison-detail').textContent;
    heatmap[2].dispatchEvent(new PointerEvent('pointerenter'));
    check($('#heatmap-detail').textContent.includes('100–<200'), 'Hover previews the cart price band');
    check(select.selectedOptions.length===0 && $('#comparison-detail').textContent===pooled &&
      $('#comparison-handoff').hidden, 'Preview leaves the comparison alone');
    heatmap[2].click();
    check($('#comparison-detail').textContent.startsWith('100–<200') &&
        heatmap[2].getAttribute('aria-label').startsWith(select.selectedOptions[0].text+', '), 'Heatmap drilldown');
    check($('#price-same').getAttribute('aria-pressed')==='true', 'Heatmap uses same-item rate');
    check(document.activeElement.id==='comparison-handoff' && !$('#comparison-handoff').hidden &&
      heatmap[2].getAttribute('aria-pressed')==='true', 'Heatmap handoff names the opened cell and receives focus');
    heatmap[7].focus();
    check($('#heatmap-detail').textContent.includes('50–<100') && select.selectedOptions.length===1,
      'Keyboard focus previews without adding a department');
    heatmap[7].click();
    check(select.selectedOptions.length===2 && $('#comparison-detail').textContent.startsWith('50–<100'),
      'Opening a second department keeps both lines and inspects its price band');
    return heatmap.length+' cells and both outcomes';
    """)


def sales(page):
    exercise(page, load('data/sales.json'), """
    const cat=$('#sales-cat'), totals=data.filter(r=>r.month==='All');
    sameOptions(cat,totals.map(r=>r.cat));
    check(!$('#sales-panel').hidden && $('#visits-panel').hidden,'Sales opens first');
    $('#view-visits').click();
    check($('#sales-panel').hidden && !$('#visits-panel').hidden,'Store visits opens');
    check($('#visits-total').textContent==='89,700,700' && $('#visits-buyers').textContent==='5,449,934','Period visits');
    check($('#visits-note').textContent.includes('15,576,893 visits · 970,560 included a purchase (6.2%)'),'December visit peak');
    all('#visits-chart button')[0].click();
    check($('#visits-note').textContent.includes('9,244,770 visits · 629,824 included a purchase (6.8%)'),'October visit rate');
    const deptVisits=JSON.parse($('#article-data').textContent).departmentVisits;
    const visitSelect=$('#visits-cat');
    sameOptions(visitSelect,['All',...new Set(deptVisits.map(r=>r.cat))]);
    for(const cat of new Set(deptVisits.map(r=>r.cat))){
        change(visitSelect,cat);
        const dept=deptVisits.filter(r=>r.cat===cat);
        check($('#visits-total').textContent===num(dept.reduce((n,r)=>n+r.n,0)),cat+' visits');
        for(const r of dept){
            const tr=all('#visits-table tr').find(tr=>tr.cells[0].textContent===
                new Date(r.month+'-02T12:00:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'}));
            check(tr.cells[1].textContent===num(r.n) && tr.cells[2].textContent===num(r.purchased),cat+' monthly visits');
        }
    }
    $('#compare-visits').click();
    const visitBars=all('#visits-chart .storebar');
    check(visitBars.length===visitSelect.options.length-1,'All department visit totals ranked');
    visitBars[0].click();
    const topVisit=visitSelect.value;
    $('#monthly-visits').click();
    check(visitSelect.value===topVisit && all('#visits-chart .trend-point').length===7,'Ranked department opens monthly trend');
    $('#view-sales').click();
    for(const r of totals){
        change(cat,r.cat);
        check($('#sales-exact-total').textContent.includes(money(r.sales)) && $('#sales-orders').textContent===num(r.orders),r.cat+' totals');
        const months=data.filter(m=>m.cat===r.cat && m.month!=='All').sort((a,b)=>a.month.localeCompare(b.month));
        check(months.length===7 && all('#sales-chart button').length===7,'month count');
        months.forEach((m,i)=>{
            all('#sales-chart button')[i].click();
            const note=$('#sales-note').textContent;
            check(note.includes(money(m.sales)) && note.includes(num(m.orders)+' purchasing sessions'),r.cat+' '+m.month);
        });
    }
    $('#compare-sales').click();
    const ranked=totals.filter(r=>r.cat!=='All').sort((a,b)=>b.sales-a.sales);
    check(all('#sales-chart button').length===ranked.length,'category count');
    ranked.forEach((r,i)=>{
        all('#sales-chart button')[i].click();
        check(cat.value===r.cat && $('#sales-exact-total').textContent.includes(money(r.sales)),'category ranking '+r.cat);
    });
    $('#monthly-sales').click();
    all('#sales-chart button')[0].click();
    check($('#sales-note').textContent.includes('Oct 2019'),'month label');
    """)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def local_server():
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT)) as server:
        thread=Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/index.html'
        finally:
            server.shutdown()
            thread.join()


def enhanced_controls(page):
    native_ids = ('sales-cat','overview-category','price-departments')

    def host(key):
        return page.locator(f'.viz-select-host[data-native-id="{key}"]')

    def choose(key, value, keyboard=False):
        native = page.locator('#'+key)
        label = native.locator(f'option[value="{value}"]').text_content()
        combo = host(key).get_by_role('combobox')
        if keyboard:
            combo.focus()
            combo.press('ArrowDown')
        else:
            host(key).locator(".ant-select-selector").click(timeout=5000)
        expect(combo).to_have_attribute('aria-expanded','true')
        combo.fill(label)
        menu = page.locator('.ant-select-dropdown:visible')
        option = menu.get_by_text(label, exact=True).last
        expect(option).to_be_visible()
        if keyboard:
            combo.press('Enter')
        else:
            option.click()
        expect(native).to_have_value(value)
        if key == 'price-departments':
            combo.press('Escape')
        expect(combo).to_have_attribute('aria-expanded','false')
        expect(host(key)).to_contain_text(label)

    for key in native_ids:
        expect(host(key).get_by_role('combobox')).to_be_visible()
        expect(page.locator('#'+key)).to_be_hidden()
    for width in (1280,320):
        page.set_viewport_size(dict(width=width,height=820))
        choose('sales-cat','electronics')
        selected_sales=next(r for r in load('data/sales.json') if r['cat']=='electronics' and r['month']=='All')
        expect(page.locator('#sales-orders')).to_have_text(f"{selected_sales['orders']:,}")
        sales_modes=page.locator('.viz-segment-host[data-first-id="monthly-sales"]')
        sales_modes.get_by_text('Compare all categories',exact=True).click()
        expect(page.locator('#compare-sales')).to_have_attribute('aria-pressed','true')
        page.locator('#sales-chart .storebar').first.click()
        top=max((r for r in load('data/sales.json') if r['month']=='All' and r['cat']!='All'),key=lambda r:r['sales'])
        expect(host('sales-cat')).to_contain_text(top['cat'].capitalize())
        sales_modes.get_by_text('Month by month',exact=True).click()
        choose('overview-category','electronics',keyboard=True)
        expect(page.locator('#sf-sankey-chart')).to_be_visible()
        choose('price-departments','electronics',keyboard=True)
        expect(page.locator('#department-legend')).to_have_text('Electronics')
        host('price-departments').locator('.ant-select-selection-item-remove').click(timeout=5000)
        expect(page.locator('#department-legend')).to_have_text('Storewide pooled rate')
        expect(host('price-departments').get_by_role('combobox')).to_have_attribute('aria-expanded','false')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),width
        page.reload()
        expect(host('sales-cat').get_by_role('combobox')).to_be_visible()
    return 'desktop and mobile, searchable pointer and keyboard controls'


def native_fallback(browser, target, offline):
    """With enhancement disabled the hydrated charts must still respond to native controls."""
    context=browser.new_context(offline=offline)
    try:
        # HTTP exercises an actual unavailable asset. The file path tests the supported opt-out.
        blocked=[]
        def block_bundle(route):
            blocked.append(route.request.url)
            route.abort()
        if offline:
            context.add_init_script('window.__DISABLE_VIZ_CONTROLS__=true')
        else:
            context.route('**/assets/viz-controls.js*',block_bundle)
        page=context.new_page()
        page.goto(target)
        page.wait_for_selector('html[data-ready=true]')
        assert offline or blocked, 'Expected the local enhancement asset to be requested'
        assert page.locator('.viz-select-host,.viz-segment-host').count()==0
        selector=page.locator('#overview-category')
        expect(selector).to_be_visible()
        selector.select_option('electronics')
        expect(selector).to_have_value('electronics')
        page.locator('#price-departments').select_option(['electronics','furniture'])
        expect(page.locator('#department-comparison path[data-series]')).to_have_count(2)
        page.locator('#sales-cat').select_option('electronics')
        return 'native multichart selection works'
    finally:
        context.close()


def check(url=None):
    failures=[]
    def run(name, fn):
        try:
            result=fn()
            print('PASS', name, result or '', flush=True)
        except Exception as exc:
            failures.append(f'{name}: {exc}')
            print('FAIL', failures[-1], flush=True)

    with local_server() as local, sync_playwright() as p:
        browser=p.chromium.launch()
        targets=[('HTTP',url or local),('offline file',(ROOT/'index.html').as_uri())]
        for label, target in targets:
            context=browser.new_context(offline=label=='offline file')
            page=context.new_page()
            errors=[]
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.goto(target)
            def ready():
                page.wait_for_selector('html[data-ready=true]',timeout=8000)
                main_figures(page)
            run(label+' hydration',ready)
            for test in (sales, shopping_funnel, department_prices):
                run(label+' '+test.__name__,lambda test=test:test(page))
            page.reload()
            run(label+' Ant Design controls',lambda: enhanced_controls(page))
            run(label+' native fallback',lambda: native_fallback(browser,target,label=='offline file'))
            page.reload()
            page.add_script_tag(path=str(ROOT/'qa/axe.min.js'))
            def layout(width):
                page.set_viewport_size(dict(width=width,height=800))
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'horizontal page overflow'
                if width == 320:
                    page.locator('#heatmap-band').select_option('5', timeout=3500)
                    assert page.locator('#department-heatmap thead th:visible').all_text_contents() == ['Department', '800+']
                    page.locator('#comparison-band').select_option('5', timeout=3500)
                    assert page.locator('#comparison-detail strong').text_content().startswith('800+')
                    page.locator('#heatmap-band').select_option('0')
                    page.locator('#comparison-band').select_option('0')
            def audit():
                violations=page.evaluate("""async()=> (await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes.slice(0,4).map(n=>n.target)])""")
                assert not violations,violations
            for width in WIDTHS:
                run(f'{label} layout {width}',lambda width=width:layout(width))
                if width in (320,1280):
                    run(f'{label} axe {width}',audit)
                    def search_menu_audit():
                        combo=page.locator('.viz-select-host[data-native-id="price-departments"]').get_by_role('combobox')
                        try:
                            page.locator('.viz-select-host[data-native-id="price-departments"] .ant-select-selector').click(timeout=5000)
                            expect(combo).to_have_attribute('aria-expanded','true')
                            menu=page.locator('.ant-select-dropdown:visible')
                            expect(menu).to_contain_text('Electronics')
                            run(f'{label} unfiltered price menu axe {width}',audit)
                            combo.fill('electronics')
                            expect(menu.locator('.ant-select-item-option')).to_have_count(1)
                            expect(menu).to_contain_text('Electronics')
                            layout(width)
                            audit()
                        finally:
                            try:
                                combo.press('Escape')
                                expect(combo).to_have_attribute('aria-expanded','false')
                                expect(page.locator('.ant-select-dropdown:visible')).to_have_count(0)
                            finally:
                                # Isolate the next audit even when keyboard dismissal regresses.
                                if combo.get_attribute('aria-expanded')=='true':
                                    page.locator('#price-comparison h3').click()
                    run(f'{label} searchable menu layout and axe {width}', search_menu_audit)
            if errors:
                failures.append(f'{label} browser errors: {errors}')
            context.close()
            static=browser.new_context(java_script_enabled=False,offline=label=='offline file')
            page=static.new_page()
            page.goto(target)
            def fallback():
                assert f"{next(r['sales'] for r in load('data/sales.json') if r['cat']==r['month']=='All'):,.2f}" in page.locator('#sales-exact-total').text_content()
                main_figures(page)
                assert page.locator('.viz-select-host').count()==0
                assert page.locator('#sales-cat').is_visible()
                assert page.locator('#department-legend').text_content()=='Storewide pooled rate'
                assert page.locator('#department-price-table tbody tr').count()==6
                assert page.locator('#sf-sankey-chart .sf-ribbon').count()==5
                assert page.locator('#sf-hide-view-only').is_disabled()
                assert page.locator('figure select:enabled, figure button:enabled').count()==0
            run(label+' no-JS fallback',fallback)
            static.close()
        browser.close()
    if failures:
        raise SystemExit('\n'.join(failures))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--url', help='Use this deployed URL for the HTTP checks')
    check(parser.parse_args().url)
