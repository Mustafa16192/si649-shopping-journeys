"""Build the article's prose, defaults, and tables from the public aggregates."""
import json
from pathlib import Path
import re
from html import escape
from export_data import validate

ROOT = Path(__file__).parent


def percent(n, d, places=1):
    return f'{100*n/d:.{places}f}'


def table(headers, rows, caption):
    head = ''.join(f'<th scope="col">{escape(str(h))}</th>' for h in headers)
    body = ''.join('<tr>'+''.join(
        f'<th scope="row">{escape(str(v))}</th>' if i == 0 else f'<td>{escape(str(v))}</td>'
        for i,v in enumerate(row))+'</tr>' for row in rows)
    return f'<table><caption>{escape(caption)}</caption><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>'


def options(categories, selected):
    return ''.join(f'<option value="{c["id"]}"'+(' selected' if c['id']==selected else '')+f'>{c["label"]}</option>' for c in categories)


def bootstrap_svg(kind, e, f):
    """Initial static render. QA later bakes responsive snapshots of the real D3 defaults."""
    content = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 330" role="img" aria-label="Default chart; exact figures are described below and in the data table.">',
               '<g font-family="Arial,sans-serif" font-size="14" fill="#64645b">']
    left,right,top,bottom = 50,750,30,275
    if kind == 'curve':
        for rate in [0,2,4,6,8,10]:
            y=bottom-rate/10*(bottom-top)
            content.append(f'<line x1="{left}" x2="{right}" y1="{y}" y2="{y}" stroke="#d9d4c9"/><text x="10" y="{y+5}">{rate}%</text>')
        for c,color in [(e,'#225d70'),(f,'#292923')]:
            points=' '.join(f'{left+i/168*(right-left):.2f},{bottom-100*n/c["viewers"]/10*(bottom-top):.2f}' for i,n in enumerate(c['cumulative']))
            content.append(f'<polyline fill="none" stroke="{color}" stroke-width="3" points="{points}"/><text x="760" y="{bottom-100*c["buyers"]/c["viewers"]/10*(bottom-top):.2f}">{c["label"]}</text>')
    else:
        for i,n in enumerate(e['hours']):
            height=100*n/e['buyers']/70*(bottom-top)
            content.append(f'<rect x="{left+i/168*(right-left):.2f}" y="{bottom-height:.2f}" width="3.5" height="{height:.2f}" fill="#225d70"/>')
        content.append('<text x="50" y="20">Share of seven-day buyers per hour</text>')
    for day in range(8):
        content.append(f'<text x="{left+day/7*(right-left):.2f}" y="300">{day}d</text>')
    content.append('</g></svg>')
    return ''.join(content)


def fallback(kind, e, f):
    wide = ROOT / 'assets' / f'{kind}-wide.svg'
    narrow = ROOT / 'assets' / f'{kind}-narrow.svg'
    if wide.exists() and narrow.exists():
        return '<div class="static-wide">'+wide.read_text()+'</div><div class="static-narrow">'+narrow.read_text()+'</div>'
    return bootstrap_svg(kind,e,f)


def build():
    data = json.loads((ROOT/'data/aggregates.json').read_text())
    validate(data)
    cats = data['categories']
    e,f = next(c for c in cats if c['id']=='electronics'),next(c for c in cats if c['id']=='furniture')
    values = {'events_m':f'{data["rawEvents"]/1e6:.2f}', 'events_full':f'{data["rawEvents"]:,}',
              'cohort_pairs':f'{data["cohortPairs"]:,}', 'excluded_ties':f'{data["excludedTies"]:,}',
              'late_min':f'{min(100*c["later"]/c["buyers"] for c in cats):.1f}',
              'late_max':f'{max(100*c["later"]/c["buyers"] for c in cats):.1f}',
              'e_first_hour':percent(e['hours'][0],e['buyers']),
              'e_after_day':percent(e['buyers']-e['cumulative'][24],e['buyers'])}
    for prefix,c in [('e',e),('f',f)]:
        values.update({f'{prefix}_buyers':f'{c["buyers"]:,}',f'{prefix}_later':f'{c["later"]:,}',
                       f'{prefix}_later_pct':percent(c['later'],c['buyers']),
                       f'{prefix}_initial_pct':percent(c['initial'],c['viewers'],2),
                       f'{prefix}_week_pct':percent(c['buyers'],c['viewers'],2),
                       f'{prefix}_mean':f'{c["meanHours"]:.2f}',
                       f'{prefix}_median_minutes':f'{c["medianHours"]*60:.2f}'})
    values['return_rows']=''.join(
        f'<button type="button" class="return-row" data-category="{c["id"]}" aria-label="Select {c["label"]}" aria-pressed="{str(c["id"]=="furniture").lower()}" disabled><span class="category-name">{c["label"]}</span><span class="proportional-bar"><span class="bar-segment initial" style="width:{100*c["initial"]/c["buyers"]:.8f}%">{percent(c["initial"],c["buyers"])}%</span><span class="bar-segment later" style="width:{100*c["later"]/c["buyers"]:.8f}%">{percent(c["later"],c["buyers"])}%</span></span></button>' for c in cats)
    values['return_detail']=f'<p class="detail-category">Furniture</p><p class="detail-number">{values["f_later_pct"]}<span>%</span></p><p class="detail-explanation">of seven-day buyers purchased <strong>only in later sessions.</strong></p><p class="detail-count">{f["later"]:,} of {f["buyers"]:,} buying users in this category. This is not a share of all viewers.</p>'
    values['returns_table']=table(['Category','Initial-session buyers','Later-only buyers','All seven-day buyers','Later-only share'],
        [[c['label'],f'{c["initial"]:,}',f'{c["later"]:,}',f'{c["buyers"]:,}',percent(c['later'],c['buyers'])+'%'] for c in cats],
        'Initial-session and later-session-only buyers sum to each category’s seven-day buying group.')
    values['options_e']=options(cats,'electronics');values['options_f']=options(cats,'furniture')
    values['curve_fallback']=fallback('curve',e,f)
    values['distribution_fallback']=fallback('distribution',e,f)
    values['curve_readout']=''.join(f'<div class="reading"><p class="reading-title">{c["label"]} · after 7 days</p><p class="reading-number">{percent(c["buyers"],c["viewers"],2)}%</p><p class="reading-detail">{c["buyers"]:,} buyers / {c["viewers"]:,} viewers</p></div>' for c in [e,f])
    values['curve_table']=table(['After first view','Electronics','Furniture'],
        [[f'{h} hours']+[f'{c["cumulative"][h]:,} ({percent(c["cumulative"][h],c["viewers"],2)}%)' for c in [e,f]] for h in [1,24,72,168]],
        f'Fixed denominators: {e["viewers"]:,} electronics viewers and {f["viewers"]:,} furniture viewers.')
    values['timing_summary']=f'<div class="timing-stat mean">Mean<strong>{e["meanHours"]:.2f} hours</strong><small>All elapsed times averaged</small></div><div class="timing-stat">Median<strong>{e["medianHours"]*60:.2f} min</strong><small>Half purchased by this point</small></div><div class="timing-stat">Same denominator<strong>{e["buyers"]:,} buyers</strong></div>'
    values['distribution_detail']=f'{values["e_first_hour"]}% purchased in the first hour; {values["e_after_day"]}% first purchased after a day. Zoom into the first hour to see the early concentration.'
    values['distribution_table']=table(['Elapsed interval','Buyers','Share of buyers'],
        [[f'{i}–{i+1} hours',f'{n:,}',percent(n,e['buyers'],2)+'%'] for i,n in enumerate(e['hours'])],
        f'Electronics: hourly counts, including each interval’s upper boundary. Denominator: {e["buyers"]:,} seven-day buyers.')
    monthly={(r['category'],r['month']):r for r in data['monthly']}
    values['monthly_table']=table(['Category','October','November'],
        [[c['label']]+[percent(monthly[c['id'],m]['later'],monthly[c['id'],m]['buyers'])+'%' for m in ['2019-10','2019-11']] for c in cats],
        'Later-session-only share of seven-day buyers, by month of first observed category view.')
    template=(ROOT/'template.html').read_text()
    result=re.sub(r'\{\{([a-z_]+)\}\}',lambda match:values[match.group(1)],template)
    assert '{{' not in result
    assert '\u2014' not in result, 'No em dashes in authored content.'
    (ROOT/'index.html').write_text(result)
    print(f'Built index.html ({len(result):,} characters), with data-derived text and static defaults.')


if __name__=='__main__':
    build()
