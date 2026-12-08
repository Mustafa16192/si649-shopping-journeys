"""Check four interactive figures against their exports, plus offline and static reading."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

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
    return exercise(page, load('data/full_flow.json')['rows'], """
    const [cat,month,branch]=all('#journey-flow select');
    const cats=['',...new Set(data.map(r=>r.category))], months=['',...new Set(data.map(r=>r.month))];
    const branches=['',...new Set(data.flatMap(r=>[r.cart,r.again,r.outcome]))];
    sameOptions(cat,cats); sameOptions(month,months); sameOptions(branch,branches);
    const names=Object.fromEntries(Array.from(branch.options,o=>[o.value,o.textContent]));
    let states=0;
    for(const c of cats){
      change(cat,c);
      for(const m of months){
        change(month,m);
        const rows=data.filter(r=>(!c||r.category===c)&&(!m||r.month===m));
        for(const b of branches){
          change(branch,b); states++;
          const sums=new Map(), links=new Map(); let total=0;
          for(const r of rows){
            const path=[r.cart,r.again,r.outcome];
            if(b && !path.includes(b)) continue;
            const key=path.map(k=>names[k]).join('|');
            sums.set(key,(sums.get(key)||0)+r.n); total+=r.n;
            const labels=['First product view',...path.map(k=>names[k])];
            for(let i=1;i<labels.length;i++){
              const edge=labels[i-1]+' → '+labels[i];
              links.set(edge,(links.get(edge)||0)+r.n);
            }
          }
          const desc=[c,m,b].join('/');
          const note=$('#journey-flow [aria-live]').textContent;
          check(total ? note.startsWith(num(total)+' shoppers') : note.includes('No shoppers'),desc+' total');
          const trs=all('#journey-flow tbody tr');
          check(trs.length===sums.size,desc+' path count');
          for(const tr of trs){
            const cells=Array.from(tr.cells,td=>td.textContent);
            const count=cells.pop(), key=cells.join('|');
            check(sums.has(key) && num(sums.get(key))===count,desc+' '+key); sums.delete(key);
          }
          const ribbons=all('#journey-flow path title').map(t=>t.textContent).sort();
          const expected=Array.from(links,([k,n])=>k+': '+num(n)+' shoppers').sort();
          check(JSON.stringify(ribbons)===JSON.stringify(expected),desc+' ribbon counts');
        }
      }
    }
    return states;
    """)


def pairs(page):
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
                assert page.locator('figure').count()==4
            run(label+' hydration',ready)
            for test in (sales,journey,pairs,timing):
                run(label+' '+test.__name__,lambda test=test:test(page))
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
            if errors:
                failures.append(f'{label} browser errors: {errors}')
            context.close()
            static=browser.new_context(java_script_enabled=False,offline=label=='offline file')
            page=static.new_page()
            page.goto(target)
            def fallback():
                assert page.locator('#sales-value').inner_text()==f"{next(r['sales'] for r in load('data/sales.json') if r['cat']==r['month']=='All'):,.2f}"
                for selector in ('#journey-flow path','#product-pairs button','#timing-chart button'):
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
