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


def show_appendix(page, show=True):
    appendix = page.locator('details#more-analyses')
    if appendix.evaluate('el=>el.open') != show:
        appendix.locator(':scope > summary').click()


def main_figures(page):
    hosts = ['#sales-chart', '#session-rows', '#journey-flow', '#department-heatmap', '#department-comparison']
    actual = page.locator('figure').evaluate_all("""
        figures=>figures.filter(f=>!f.closest('#more-analyses')).map(f=>[
          f.querySelector('.figure-num')?.textContent.trim(),
          [...f.querySelectorAll('[id]')].map(el=>'#'+el.id)
        ])
    """)
    assert len(actual) == len(hosts), actual
    for i, ((number, ids), host) in enumerate(zip(actual, hosts), 1):
        assert number == f'Figure {i}' and host in ids, (number, ids, host)
    appendix = page.locator('details#more-analyses')
    assert not appendix.evaluate('el=>el.open'), 'Additional analyses must start collapsed'
    for selector in ('#audience-chart', '#price-chart', '#brand-pairs', '#timing-chart'):
        assert appendix.locator(selector).count() == 1, selector


def session_outcomes(page):
    source=load('data/session_outcomes.json')
    atlas={r['outcome']:r['n'] for r in load('eda/data/eda.json')['sessionOutcomes'] if r['period']=='All'}
    assert {k:n for k,n in source['All'].items() if n}==atlas
    return exercise(page,source,"""
    const c=$('#session-category');
    sameOptions(c,Object.keys(data));
    check(c.value==='All','initial scope');
    for(const [scope,counts] of Object.entries(data)){
        change(c,scope);
        const total=Object.values(counts).reduce((a,b)=>a+b,0);
        check($('#session-base').textContent.includes(num(total)),scope+' total');
        const rows=all('#session-rows tr');
        check(rows.length===Object.keys(counts).length,scope+' row count');
        for(const row of rows){
            const [name,count,share]=row.cells;
            const n=counts[name.textContent];
            check(count.textContent===num(n),scope+' count');
            const label=n>0 && n/total<0.001?'<0.1%':(100*n/total).toFixed(1)+'%';
            check(share.textContent===label,scope+' share');
        }
    }
    change(c,'All');
    return Object.keys(data).length;
    """)


def department_prices(page):
    source = load('data/department_prices.json')
    return exercise(page, source, """
    const select = $('#price-dept-a');
    const heatmap = all('#department-heatmap td button');
    check(heatmap.length === data.length, 'Every department and band has a cell');
    sameOptions(select, [...new Set(data.map(r=>r.category))]);
    for (const metric of ['buyers','any_buyers']) {
        $(metric === 'buyers' ? '#price-same' : '#price-any').click();
        for (const category of [...select.options].map(o=>o.value)) {
            change(select,category);
            const rows = all('#department-price-table tbody tr');
            for (const record of data.filter(r=>r.category===category)) {
                check(record.buyers<=record.any_buyers && record.any_buyers<=record.shoppers, 'Nested counts');
                const text = rows[record.band].cells[1].textContent;
                check(record.shoppers ? text.includes(num(record[metric])+' of '+num(record.shoppers)) :
                    text === 'No eligible shoppers', category+' '+metric+' '+record.band);
            }
        }
    }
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


def audience(page):
    atlas = load('eda/data/eda.json')['summary']
    rows = [r for r in atlas if r['period']=='All' and r['category']!='All']
    return exercise(page, {'rows':rows, 'paths':load('data/full_flow.json')['rows']}, """
    const select=$('#audience-category'), tree=$('#tree-category'), month=$('#tree-month');
    const pct=n=>new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:2}).format(n);
    sameOptions(select,['',...data.rows.map(r=>r.category)]);
    check(select.value==='' && tree.value==='','default audience');
    const marks=all('#audience-chart .aud-mark'), table=all('#audience-chart tbody tr');
    check(marks.length===data.rows.length && table.length===marks.length,'mark/table coverage');
    for(const r of data.rows){
      const mark=marks.find(el=>el.dataset.category===r.category);
      const name=Array.from(select.options).find(o=>o.value===r.category).text;
      const tr=table.find(tr=>tr.cells[0].textContent===name);
      check(tr && Array.from(tr.cells,td=>td.textContent).join('|')===
            [name,num(r.users),num(r.buyers),pct(r.buyers/r.users)].join('|'),r.category+' audience counts');
      change(month,'2019-10');
      mark.dispatchEvent(new MouseEvent('click',{bubbles:true}));
      const n=data.paths.filter(p=>p.category===r.category).reduce((a,p)=>a+p.n,0);
      check(select.value===r.category && tree.value===r.category && month.value==='' &&
            $('#journey-flow [data-node="view"] .jt-count').textContent===num(n),r.category+' linked tree');
      check(mark.getAttribute('aria-pressed')==='true' &&
            $('#audience-chart [role=status]').textContent.includes(pct(r.buyers/r.users)),r.category+' selection');
    }
    change(select,'');
    check(tree.value==='' && marks.every(m=>m.getAttribute('aria-pressed')==='false'),'reset linked audience');
    return marks.length;
    """)


def price_rows():
    rows = load('data/price_followthrough.json')
    by_category = {}
    for row in rows:
        bins = by_category.setdefault(row['category'], {})
        assert row['band'] not in bins, (row['category'], row['band'])
        assert isinstance(row['shoppers'], int) and isinstance(row['buyers'], int)
        assert 0 <= row['buyers'] <= row['shoppers']
        bins[row['band']] = row
    for category, bins in by_category.items():
        assert set(bins) == set(range(6)), category
    assert 'electronics.smartphone' in by_category
    return by_category


def price(page):
    groups = price_rows()
    selector = page.locator('#price-category')
    assert selector.input_value()=='electronics.smartphone'
    return exercise(page,groups,"""
    const select=$('#price-category'), categories=Object.keys(data);
    sameOptions(select,categories);
    const pct=n=>new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:2}).format(n);
    let tested=0;
    for(const c of categories){
      change(select,c);
      const bands=Object.values(data[c]), marks=all('#price-chart .pc-band');
      const rows=all('#price-table tbody tr');
      check(marks.length===6 && rows.length===6,c+' six intervals');
      const shoppers=bands.reduce((n,r)=>n+r.shoppers,0), buyers=bands.reduce((n,r)=>n+r.buyers,0);
      const avg=$('#price-chart .pc-average'), legend=$('#price-chart .pc-legend').textContent;
      check(shoppers ? avg && legend.endsWith(': '+pct(buyers/shoppers)) :
                       !avg && legend.toLowerCase().includes('unavailable'),c+' weighted baseline');
      let weightedY=0;
      bands.forEach((r,i)=>{
        const mark=marks[i], cells=Array.from(rows[i].cells,td=>td.textContent);
        const rate=r.shoppers?pct(r.buyers/r.shoppers):'Unavailable';
        check(cells.slice(1).join('|')===[num(r.shoppers),num(r.buyers),rate].join('|'),c+' table '+i);
        check(Number(mark.dataset.band)===r.band && mark.querySelector('.pc-band-label').textContent===cells[0],c+' interval');
        const dot=mark.querySelector('circle');
        check(!!dot===!!r.shoppers,c+' zero-denominator mark');
        if(dot) weightedY+=Number(dot.getAttribute('cy'))*r.shoppers;
        mark.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        const note=$('#price-detail').textContent;
        check(mark.getAttribute('aria-pressed')==='true' && note.includes(cells[0]) &&
              note.includes(r.shoppers ? num(r.buyers)+' of '+num(r.shoppers)+' shoppers bought ('+rate+')' :
                            '0 shoppers and 0 buyers'),c+' detail '+i);
        tested++;
      });
      if(shoppers) check(Math.abs(Number(avg.getAttribute('y1'))-weightedY/shoppers)<1e-7,c+' weighted line position');
    }
    change(select,'electronics.smartphone');
    return categories.length+' subcategories, '+tested+' bands';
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


def brand_pairs(page):
    """Check the category-and-brand supplement against its exported ranks."""
    data = load('data/brand_pairs.json')
    assert data['baskets'] == next(r['orders'] for r in load('data/sales.json')
                                   if r['cat'] == r['month'] == 'All')
    for mode in ('candidatePairs', 'crossPairs', 'pairs'):
        assert set(data[mode]) == {'All', *data['categories']}
        for category, rows in data[mode].items():
            seen = set()
            assert [p['baskets'] for p in rows] == sorted((p['baskets'] for p in rows), reverse=True)
            for pair in rows:
                a, b = (data['products'][pair[k]] for k in ('a','b'))
                key = frozenset((pair['a'], pair['b']))
                assert len(key) == 2 and key not in seen
                seen.add(key)
                assert (a['category'], a['brand']) != (b['category'], b['brand'])
                assert category == 'All' or category in (a['department'], b['department'])
                assert mode == 'pairs' or a['category'] != b['category']
                assert 2 <= pair['shoppers'] <= pair['baskets'] <= min(a['baskets'], b['baskets'])
    # Every storewide top-20 candidate must also rank in a member department's top 20.
    # Merging those shortlists checks the default ranking independently of its UI.
    def rank(pair):
        return -pair['baskets'], -pair['shoppers'], int(pair['a']), int(pair['b'])

    def above_baseline(pair):
        margins = data['products']
        return pair['baskets'] * data['baskets'] > margins[pair['a']]['baskets'] * margins[pair['b']]['baskets']

    shortlist = data['candidatePairs']
    departmental = {}
    backfilled = False
    for scope, candidates in shortlist.items():
        cross = data['crossPairs'][scope]
        eligible_prefix = [pair for pair in cross if above_baseline(pair)]
        assert len(candidates) <= 20 and all(above_baseline(p) for p in candidates), scope
        assert candidates == sorted(candidates, key=rank), scope
        assert candidates[:len(eligible_prefix)] == eligible_prefix, scope
        if len(cross) < 20:
            assert candidates == eligible_prefix, scope
        if len(candidates) > len(eligible_prefix):
            backfilled = True
        if scope != 'All':
            departmental.update({(p['a'], p['b']): p for p in candidates})
    assert backfilled, 'Seven-month fixture must include candidates beyond the cross-category top 20'
    assert shortlist['All'] == sorted(departmental.values(), key=rank)[:20]
    return check_brand_controls(page, data)


def check_brand_controls(page, data):
    show_appendix(page)
    host = page.locator('#brand-pairs')
    assert host.is_visible() and not page.locator('#product-pairs select').is_visible()
    assert host.locator('select').nth(0).input_value() == 'All'
    assert host.locator('select').nth(1).input_value() == 'candidatePairs'
    return exercise(page, data, """
    const root = $('#brand-pairs');
    const [cat,mode] = root.querySelectorAll('select');
    const rows = () => Array.from(root.querySelectorAll('.bp-row'));
    const more = root.querySelector('.bp-more');
    const names = v => v[0].toUpperCase()+v.slice(1).replaceAll('_',' ');
    const label = p => names(p.category.split('.').pop())+' · '+names(p.brand);
    const pct = n => new Intl.NumberFormat('en-US',{style:'percent',maximumSignificantDigits:3}).format(n);
    const lift = n => new Intl.NumberFormat('en-US',{maximumSignificantDigits:3}).format(n);
    sameOptions(cat,['All',...data.categories]); sameOptions(mode,['candidatePairs','crossPairs','pairs']);
    check(mode.options[0].value==='candidatePairs','candidate shortlist must be first');
    check(rows()[0].querySelector('.bp-count').textContent===num(data.candidatePairs.All[0].baskets),
          'initial storewide candidate count');
    let verified=0;
    for(const key of ['candidatePairs','crossPairs','pairs']){
      change(mode,key);
      for(const c of ['All',...data.categories]){
        change(cat,c);
        const expected=data[key][c];
        const where=c+'/'+key;
        check(rows().length===Math.min(5,expected.length),where+' initial count');
        check(more.hidden===(expected.length<=5),where+' expand availability');
        if(!expected.length){
          check(root.textContent.includes('No qualifying pairs'),where+' empty');
          continue;
        }
        check(rows()[0].getAttribute('aria-expanded')==='true',where+' initial selection');
        if(!more.hidden) more.click();
        check(rows().length===expected.length,where+' expanded count');
        expected.forEach((p,i)=>{
          let a=data.products[p.a], b=data.products[p.b];
          if(c!=='All' && a.department!==c) [a,b]=[b,a];
          let button=rows()[i];
          check(button.querySelector('.bp-count').textContent===num(p.baskets),where+' row count');
          check(button.querySelector('.bp-products').textContent===label(a)+' + '+label(b),where+' row label');
          if(button.getAttribute('aria-expanded')!=='true') button.click();
          button=rows()[i];
          const panel=root.querySelector('.bp-detail');
          check(panel && panel.id===button.getAttribute('aria-controls'),where+' selected detail');
          const conditional=p.baskets/a.baskets, baseline=b.baskets/data.baskets;
          for(const value of [num(p.baskets)+' shared sessions across '+num(p.shoppers)+' distinct shoppers',
              pct(conditional)+' of '+num(a.baskets)+' sessions',pct(baseline)+' of all '+num(data.baskets),
              '('+num(b.baskets)+' sessions)',lift(conditional/baseline)+'×',a.category+' · '+a.brand+' + '+b.category+' · '+b.brand]){
            check(panel.textContent.includes(value),where+' missing '+value);
          }
          button.click();
          check(!root.querySelector('.bp-detail'),where+' collapse');
          verified++;
        });
        if(!more.hidden){
          more.click();
          check(rows().length===5 && more.getAttribute('aria-expanded')==='false',where+' restore top five');
        }
      }
    }
    return verified;
    """)


def open_sku_details(page):
    show_appendix(page)
    disclosure = page.locator('#product-pairs').locator('xpath=ancestor::details[1]')
    if disclosure.get_attribute('open') is None:
        disclosure.locator('summary').first.click()
    assert page.locator('#product-pairs').is_visible()


def pairs(page):
    open_sku_details(page)
    return exercise(page, load('data/product_pairs.json'), """
    const cat=$('#product-pairs select'), categories=['All',...data.categories];
    const pct=n=>new Intl.NumberFormat('en-US',{style:'percent',maximumSignificantDigits:3}).format(n);
    sameOptions(cat,categories);
    let count=0;
    for(const c of categories){
      change(cat,c);
      const buttons=all('#product-pairs button'), rows=data.pairs[c]||[];
      check(buttons.length===rows.length,'pair count '+c);
      if(!rows.length) check($('#product-pairs [aria-live]').textContent.includes('No product pair'),c+' empty');
      rows.forEach((p,i)=>{
        let a=p.a,b=p.b;
        if(c!=='All' && data.products[a].department!==c) [a,b]=[b,a];
        check(a!==b && (c==='All'||data.products[a].department===c) && p.shoppers>=2 && p.baskets>=p.shoppers,'pair eligibility '+c);
        check(i===0 || rows[i-1].baskets>=p.baskets,'frequency order '+c);
        buttons[i].click(); count++;
        const detail=$('#product-pairs [aria-live]').textContent;
        for(const value of ['#'+a,'#'+b,num(p.baskets)+' shared baskets',num(p.shoppers)+' distinct shoppers',
             pct(p.baskets/data.products[a].baskets)+' also contained',pct(data.products[b].baskets/data.baskets)+' contained']){
          check(detail.includes(value),c+' missing '+value);
        }
        check(buttons[i].getAttribute('aria-pressed')==='true','selected pair');
      });
    }
    return count;
    """)


def timing(page):
    show_appendix(page)
    source = [r for r in load('eda/data/journeys.json')['curves'] if r['period']=='All']
    return exercise(page, source, """
    const cat=$('#timing-cat'), cutoff=$('#cutoff'), times=[3600,86400,172800,259200,345600,432000,518400,604800];
    const cats=[...new Set(data.map(r=>r.category))]; sameOptions(cat,cats); sameOptions(cutoff,times);
    let count=0;
    for(const c of cats){
      change(cat,c);
      times.forEach((s,i)=>{
        change(cutoff,s);
        const r=data.find(r=>r.category===c && r.seconds===s), note=$('#timing-note').textContent;
        check(note.includes(num(r.buyersBy)+' of '+num(r.buyers)) && note.includes(num(r.buyers-r.buyersBy)+' ('),c+' '+s);
        const buttons=all('#timing-chart button');
        check(buttons.length===8 && buttons[i].getAttribute('aria-pressed')==='true','active cutoff');
        buttons[(i+1)%8].click(); check(cutoff.value===String(times[(i+1)%8]),'linked cutoff');
        count++;
      });
    }
    return count;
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
    show_appendix(page)
    native_ids = ('sales-cat','audience-category','tree-category','tree-month','tree-trace','price-category')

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
        choose('audience-category','furniture',keyboard=True)
        expect(page.locator('#tree-category')).to_have_value('furniture')
        expect(page.locator('#tree-month')).to_have_value('')
        expect(host('tree-category')).to_contain_text('Furniture')
        expect(host('tree-month')).to_contain_text('All months')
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
        choose('price-category','accessories.bag',keyboard=True)
        expect(page.locator('#price-detail')).to_contain_text('Bag')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),width
        page.reload()
        show_appendix(page)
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
        show_appendix(page)
        selector=page.locator('#audience-category')
        expect(selector).to_be_visible()
        selector.select_option('electronics')
        expect(page.locator('#tree-category')).to_have_value('electronics')
        expect(page.locator('#price-category')).to_have_value('electronics.smartphone')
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
            for test in (sales, audience, journey, journey_layout, journey_interactions,
                         journey_downloads, price, session_outcomes, department_prices, brand_pairs, pairs, timing):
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
                        combo=page.locator('.viz-select-host[data-native-id="price-dept-a"]').get_by_role('combobox')
                        try:
                            page.locator('.viz-select-host[data-native-id="price-dept-a"] .ant-select-selector').click(timeout=5000)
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
                    def expanded():
                        open_sku_details(page)
                        try:
                            run(f'{label} expanded SKU layout {width}', lambda: layout(width))
                            run(f'{label} expanded SKU axe {width}', audit)
                        finally:
                            page.locator('#product-pairs').locator('xpath=ancestor::details[1]/summary').click()
                            show_appendix(page, False)
                    run(f'{label} SKU disclosure {width}',expanded)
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
                show_appendix(page)
                assert page.locator('#sales-cat').is_visible()
                assert page.locator('#audience-chart .aud-mark').count()==14
                assert page.locator('#price-category').input_value()=='electronics.smartphone'
                assert page.locator('#price-table tbody tr').count()==6
                assert page.locator('#brand-pairs .bp-row').first.is_visible()
                assert page.locator('#brand-pairs .bp-detail').is_visible()
                assert not page.locator('#product-pairs select').is_visible()
                open_sku_details(page)
                for selector in ('#session-rows tr','#journey-flow .jt-card[data-node="view"]','#product-pairs button','#timing-chart button'):
                    assert page.locator(selector).count(),selector
                assert '789,078' in page.locator('#timing-note').inner_text()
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
