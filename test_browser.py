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
    hosts = ['#sales-chart', '#sf-views', '#journey-flow', '#department-heatmap', '#department-comparison']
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
    change(selector,'');
    $('#sf-view-sankey').click();
    const showViewOnly = $('#sf-show-view-only');
    check(!showViewOnly.disabled,'Sankey toggle is enabled after hydration');
    check(all('#sf-sankey-chart .sf-ribbon').length===5,'All paths visible');
    showViewOnly.click();
    check(all('#sf-sankey-chart .sf-ribbon').length===4,'Only one path hidden');
    check($('#sf-sankey-chart').textContent.includes('No purchase after cart880,998'),'Post-cart drop-offs still shown');
    check($('#sf-sankey-scope').textContent.includes('1,874,066 shoppers shown'),'Filtered cohort announced');
    check(all('#sf-sankey-paths tr').map(row=>row.cells[1].textContent).join('/')==='1,702,167/880,998/821,169/171,899',
        'Filtered link counts');
    showViewOnly.click();
    check(all('#sf-sankey-chart .sf-ribbon').length===5,'All paths restored');
    $('#sf-view-funnel').click();
    return selector.options.length+' category selections';
    """)


def department_prices(page):
    source = load('data/department_prices.json')
    return exercise(page, source, """
    const select = $('#price-departments');
    const heatmap = all('#department-heatmap td button');
    check(heatmap.length === data.length, 'Every department and band has a cell');
    sameOptions(select, [...new Set(data.map(r=>r.category))]);
    const choose = values => {
        for (const option of select.options) option.selected = values.includes(option.value);
        select.dispatchEvent(new Event('change',{bubbles:true}));
    };
    check($('#department-legend').textContent==='All departments','Starts overall');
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
    choose([]);
    check($('#comparison-detail').textContent.includes('559,240 of 1,269,293'), 'Clearing restores pooled any-item rate');
    heatmap[2].click();
    check($('#comparison-detail').textContent.startsWith('100–<200') &&
        heatmap[2].getAttribute('aria-label').startsWith(select.selectedOptions[0].text+', '), 'Heatmap drilldown');
    check($('#price-same').getAttribute('aria-pressed')==='true', 'Heatmap uses same-item rate');
    return heatmap.length+' cells and both outcomes';
    """)


def sales(page):
    exercise(page, load('data/sales.json'), """
    const cat=$('#sales-cat'), totals=data.filter(r=>r.month==='All');
    sameOptions(cat,totals.map(r=>r.cat));
    for(const r of totals){
        change(cat,r.cat);
        check($('#sales-value').textContent===money(r.sales) && $('#sales-orders').textContent===num(r.orders),r.cat+' totals');
        const months=data.filter(m=>m.cat===r.cat && m.month!=='All').sort((a,b)=>a.month.localeCompare(b.month));
        check(months.length===7 && all('#sales-chart button').length===7,'month count');
        months.forEach((m,i)=>{
            all('#sales-chart button')[i].click();
            const note=$('#sales-note').textContent;
            check(note.includes(money(m.sales)) && note.includes(num(m.orders)+' orders'),r.cat+' '+m.month);
        });
    }
    $('#compare-sales').click();
    const ranked=totals.filter(r=>r.cat!=='All').sort((a,b)=>b.sales-a.sales);
    check(all('#sales-chart button').length===ranked.length,'category count');
    ranked.forEach((r,i)=>{
        all('#sales-chart button')[i].click();
        check(cat.value===r.cat && $('#sales-value').textContent===money(r.sales),'category ranking '+r.cat);
    });
    $('#monthly-sales').click();
    all('#sales-chart button')[0].click();
    check($('#sales-note').textContent.includes('Oct 2019'),'month label');
    """)


def journey(page):
    return exercise(page, load('data/full_flow.json'), """
    const cat=$('#tree-category'), month=$('#tree-month');
    const cats=['',...new Set(data.rows.map(r=>r.category))];
    const months=['',...new Set(data.rows.map(r=>r.month))];
    sameOptions(cat,cats); sameOptions(month,months);
    const outcomes=['original','other','none'];
    const ids=['view','sameCart','otherCart','noCart','sameCart__again','sameCart__noMore','otherCart__again','otherCart__noMore'];
    let scopes=0;
    for(const c of cats) {
      change(cat,c);
      for(const m of months) {
        change(month,m); scopes++;
        const {root:tree,filters}=window.journeyTree(data,c,m);
        check(filters.category===(c||'All categories') && filters.month===(m||'All months'),'scope metadata');
        const totals=new Map(ids.map(id=>[id,{original:0,other:0,none:0}]));
        for(const r of data.rows){
          if((c && c!==r.category)||(m && m!==r.month)) continue;
          const path=['view',r.cart];
          if(r.cart!=='noCart') path.push(r.cart+'__'+r.again);
          path.forEach(id=>totals.get(id)[r.outcome]+=r.n);
        }
        const visited=[];
        function verify(node,parent){
          visited.push(node.id);
          const counts=totals.get(node.id);
          const context=[c,m,node.id].join('/');
          check(node.count===Object.values(counts).reduce((a,b)=>a+b,0),context+' count');
          for(const [raw,key] of [['original','boughtViewed'],['other','boughtOther'],['none','noPurchase']]){
            check(node.outcomes[key]===counts[raw],context+' '+key);
          }
          check(Boolean(node.isPassthrough)===(node.id==='noCart'),context+' passthrough');
          check(node.stage===(node.id==='view'?1:node.id.includes('__')?3:2) && node.label,context+' metadata');
          check(node.pctOfParent===(parent ? node.count/parent : 0),context+' parent fraction');
          check(node.pctOfRoot===(tree.count ? node.count/tree.count : 0),context+' root fraction');
          if(node.children.length){
            check(node.count===node.children.reduce((n,d)=>n+d.count,0),context+' child conservation');
            node.children.forEach(child=>verify(child,node.count));
          }
        }
        verify(tree,tree.count);
        check(visited.sort().join() === [...ids].sort().join(),'tree structure');
        const terminals=['sameCart__again','sameCart__noMore','otherCart__again','otherCart__noMore','noCart'];
        const pct=(n,d)=>((d ? n/d : 0)*100).toFixed(1)+'%';
        const sum=id=>Object.values(totals.get(id)).reduce((a,b)=>a+b,0);
        for(const basis of ['all','parent']){
          $('#tree-'+basis).click();
          check($('#tree-'+basis).getAttribute('aria-pressed')==='true',basis+' basis');
          for(const id of terminals){
            const card=$('#journey-flow .jt-card[data-node="'+id+'__outcome"]');
            const dest=totals.get(id);
            check(card && card.querySelector('.jt-rate').textContent.startsWith(pct(dest.original+dest.other,sum(id))),
                  [c,m,id,'purchase rate'].join('/'));
            const metrics=Array.from(card.querySelectorAll('.jt-value'),e=>e.textContent);
            const expected=outcomes.map(k=>num(dest[k])+' · '+pct(dest[k],basis==='all'?tree.count:sum(id)));
            check(JSON.stringify(metrics)===JSON.stringify(expected),[c,m,id,basis,'outcome shares'].join('/'));
          }
          for(const id of ids){
            const card=$('#journey-flow .jt-card[data-node="'+id+'"]');
            const parent=id.includes('__') ? id.split('__')[0] : 'view';
            check(card && card.querySelector('.jt-count').textContent===num(sum(id)),[c,m,id,'count'].join('/'));
            const share=card.querySelector('.jt-share').textContent.split(' ')[0];
            check(share===pct(sum(id),basis==='all'?tree.count:sum(parent)),[c,m,id,basis,share].join('/'));
          }
        }
      }
    }
    change(cat,''); change(month,'');
    return scopes;
    """)


def journey_interactions(page):
    chart = page.locator('#journey-flow')
    trace = chart.locator('#tree-trace')
    page.set_viewport_size(dict(width=1280, height=900))
    def card(node):
        return chart.locator(f'.jt-card[data-node="{node}"]')

    def dimmed(node):
        return card(node).evaluate("el=>el.classList.contains('jt-dim')")

    card('view').focus()
    for key, expected in [('ArrowRight','sameCart'),('ArrowDown','otherCart'),
                          ('ArrowRight','otherCart__again'),('ArrowDown','otherCart__noMore'),
                          ('ArrowUp','otherCart__again'),('ArrowLeft','otherCart')]:
        page.keyboard.press(key)
        assert card(expected).evaluate('el=>el===document.activeElement'), (key,expected)
    page.keyboard.press('Enter')
    assert trace.input_value()=='otherCart' and dimmed('sameCart') and not dimmed('otherCart__again')
    page.keyboard.press('Escape')
    assert trace.input_value()=='' and not dimmed('sameCart')
    card('sameCart__again').hover()
    assert chart.locator('.jt-tooltip').is_visible() and dimmed('noCart')
    card('sameCart__again').click()
    assert trace.input_value()=='sameCart__again'
    card('sameCart__again').click()
    assert trace.input_value()==''
    # Click the middle of the SVG hit stroke in screen coordinates (a real pointer event).
    hit=chart.locator('.jt-edge[data-to="otherCart__noMore"] .jt-hit')
    hit.scroll_into_view_if_needed()
    xy=hit.evaluate("""el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());
                           return [p.x,p.y]}""")
    page.mouse.click(*xy)
    assert trace.input_value()=='otherCart__noMore' and dimmed('sameCart')
    page.keyboard.press('Escape')
    outcome='otherCart__again__outcome'
    card(outcome).focus()
    page.keyboard.press('Space')
    details=chart.locator('.jt-exact')
    assert trace.input_value()=='otherCart__again' and details.evaluate('el=>el.open')
    assert trace.locator('option').count()==8 and trace.locator('option[value$="__outcome"]').count()==0
    assert chart.locator('.jt-exact tbody tr.jt-active').count()==3
    assert chart.locator('.jt-exact tbody tr.jt-active').first.get_attribute('data-path')=='otherCart__again'
    page.keyboard.press('Escape')
    assert trace.input_value()=='' and not dimmed('noCart')
    details.locator('summary').click()


def set_native(select, value):
    """Drive the preserved native hook even when an enhanced control is visible."""
    select.evaluate("""(el, value) => {
        el.value = value;
        if (el.value !== value) throw Error('Missing native option: '+value);
        el.dispatchEvent(new Event('change', {bubbles:true}));
    }""", value)


def journey_downloads(page):
    chart = page.locator('#journey-flow')
    data = load('data/full_flow.json')
    category = 'electronics'
    month = '2019-10'
    set_native(chart.locator('#tree-category'), category)
    set_native(chart.locator('#tree-month'), month)
    details = chart.locator('.jt-exact')
    if not details.evaluate('el=>el.open'):
        details.locator('summary').click()
    try:
        with page.expect_download(timeout=8000) as pending:
            chart.get_by_role('button', name=re.compile('CSV', re.I)).click(timeout=5000)
        download = pending.value
        assert download.suggested_filename.lower().endswith('.csv')
        with download.path().open(encoding='utf-8-sig', newline='') as file:
            exported = list(csv.DictReader(file))
        assert download.suggested_filename == f'journey-{category}-{month}.csv'
        scoped = [r for r in data['rows'] if r['category'] == category and r['month'] == month]
        expected = sum(r['n'] for r in scoped)
        first={'sameCart':'Carted viewed item','otherCart':'Carted another item','noCart':'No preceding cart'}
        further={'again':'Carted again','noMore':'No further cart','bypass':'No cart step'}
        outcomes={'original':'Bought viewed item','other':'Bought only other items','none':'No purchase in 7 days'}
        counts={(r['cart'],r['again'],r['outcome']):r['n'] for r in scoped}
        expected_rows=[]
        for cart, cart_label in first.items():
            for step in (['bypass'] if cart=='noCart' else ['again','noMore']):
                path_total=sum(counts.get((cart,step,k),0) for k in outcomes)
                for k,label in outcomes.items():
                    n=counts.get((cart,step,k),0)
                    expected_rows.append((cart_label,further[step],label,str(n),
                                          f'{100*(n/path_total if path_total else 0):.1f}%',
                                          f'{100*(n/expected if expected else 0):.1f}%'))
        assert list(exported[0]) == ['First cart before purchase','Further cart activity','Seven-day outcome',
                                     'Shoppers','% of path','% of all views']
        assert sorted(tuple(r.values()) for r in exported)==sorted(expected_rows)
        displayed=details.locator('tbody tr').evaluate_all(
            'rows=>rows.map(r=>Array.from(r.cells,(cell,i)=>i===3?cell.textContent.replaceAll(",",""):cell.textContent))')
        assert sorted(map(tuple,displayed)) == sorted(expected_rows)
        page.emulate_media(media='print')
        card = chart.locator('[data-node="view"]')
        assert card.is_visible() and f'{expected:,}' in card.inner_text()
        assert chart.locator('#tree-category').is_hidden(), 'Print view includes interactive controls'
        return f'{len(exported)} CSV rows and filtered print view'
    finally:
        page.emulate_media(media='screen')
        if details.evaluate('el=>el.open'):
            details.locator('summary').click()
        set_native(chart.locator('#tree-category'), '')
        set_native(chart.locator('#tree-month'), '')


def journey_layout(page):
    """Cards must occupy distinct screen areas, even where adjacent branches have few shoppers."""
    for width in (960, 1280, 1440):
        page.set_viewport_size(dict(width=width, height=900))
        intersections = page.locator('#journey-flow [data-node]').evaluate_all("""
          cards => {
            const rects=cards.map(el=>[el.dataset.node,el.getBoundingClientRect()])
                             .filter(([,r])=>r.width && r.height);
            if(rects.length<4) throw Error('Missing visible journey cards');
            const hits=[];
            for(const [i,[a,x]] of rects.entries()) for(const [b,y] of rects.slice(i+1)){
              const w=Math.min(x.right,y.right)-Math.max(x.left,y.left);
              const h=Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top);
              if(w>1 && h>1) hits.push([a,b,Math.round(w),Math.round(h)]);
            }
            return hits;
          }
        """)
        assert not intersections, (width, intersections)
    return '960, 1280, 1440 px'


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
    native_ids = ('sales-cat','tree-category','tree-month','tree-trace','price-departments')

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
        choose('tree-category','electronics')
        choose('tree-month','2019-11',keyboard=True)
        choose('tree-trace','otherCart__again',keyboard=True)
        expect(page.locator('.jt-card[data-node=otherCart__again]')).to_have_attribute('aria-pressed','true')
        # A tree card writes directly to the native trace selector.
        page.locator('.jt-card[data-node=sameCart]').click()
        expect(page.locator('#tree-trace')).to_have_value('sameCart')
        expect(host('tree-trace')).to_contain_text('Carted viewed item')
        page.keyboard.press('Escape')
        expect(host('tree-trace')).to_contain_text('All journeys')
        basis=page.locator('.viz-segment-host[data-first-id="tree-parent"]')
        basis.get_by_text('All views',exact=True).click()
        expect(page.locator('#tree-all')).to_have_attribute('aria-pressed','true')
        basis.get_by_text('Parent step',exact=True).click()
        choose('price-departments','electronics',keyboard=True)
        expect(page.locator('#department-legend')).to_have_text('Electronics')
        host('price-departments').locator('.ant-select-selection-item-remove').click(timeout=5000)
        expect(page.locator('#department-legend')).to_have_text('All departments')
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
        selector=page.locator('#tree-category')
        expect(selector).to_be_visible()
        selector.select_option('electronics')
        expect(page.locator('#tree-category')).to_have_value('electronics')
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
            for test in (sales, shopping_funnel, journey, journey_layout, journey_interactions,
                         journey_downloads, department_prices):
                run(label+' '+test.__name__,lambda test=test:test(page))
            page.reload()
            run(label+' Ant Design controls',lambda: enhanced_controls(page))
            run(label+' native fallback',lambda: native_fallback(browser,target,label=='offline file'))
            page.reload()
            page.add_script_tag(path=str(ROOT/'qa/axe.min.js'))
            def layout(width):
                page.set_viewport_size(dict(width=width,height=800))
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'horizontal page overflow'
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
                assert page.locator('#sales-value').text_content()==f"{next(r['sales'] for r in load('data/sales.json') if r['cat']==r['month']=='All'):,.2f}"
                main_figures(page)
                assert page.locator('.viz-select-host').count()==0
                assert page.locator('#sales-cat').is_visible()
                assert page.locator('#department-legend').text_content()=='All departments'
                assert page.locator('#department-price-table tbody tr').count()==6
                assert page.locator('#journey-flow .jt-card[data-node="view"]').count()==1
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
