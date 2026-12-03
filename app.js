/* D3's margin/scale/join pattern, adapted to vanilla JS and aggregate-only data.
 * Every control is local to its figure. No network calls or row-level identifiers.
 */
(() => {
  'use strict';
  const data = window.ARTICLE_DATA;
  if (!data || !window.d3) return;
  const categories = data.categories;
  const byId = Object.fromEntries(categories.map(c => [c.id, c]));
  const $ = id => document.getElementById(id);
  const count = n => n.toLocaleString('en-US');
  const pct = (n, d, digits = 1) => (100 * n / d).toFixed(digits);
  const title = text => text[0].toUpperCase() + text.slice(1);
  const C = {blue: '#225d70', ink: '#292923', muted: '#64645b', rust: '#a3452f', rule: '#d9d4c9', paper: '#f8f5ef'};
  const state = {a: 'electronics', b: 'furniture', hour: 168, category: 'electronics', returnCategory: 'furniture', denominator: 'buyers'};
  const duration = hours => hours < 1 ? `${(hours * 60).toFixed(2)} min` : `${hours.toFixed(2)} hours`;
  const checkpoint = hours => hours % 24 === 0 ? `${hours / 24} ${hours === 24 ? 'day' : 'days'}` : `${hours} hours`;

  function makeSvg(id, height, description) {
    const host = $(id);
    const width = Math.max(250, host.clientWidth);
    const svg = d3.create('svg').attr('viewBox', `0 0 ${width} ${height}`)
      .attr('role', 'img').attr('aria-labelledby', `${id}-name ${id}-description`);
    svg.append('title').attr('id', `${id}-name`).text(description.title);
    svg.append('desc').attr('id', `${id}-description`).text(description.text);
    return {host, width, height, svg};
  }

  function commit({host, svg}) { host.replaceChildren(svg.node()); }

  function axes(svg, x, y, bounds, ticks, formatX, yTicks = 5) {
    svg.append('g').attr('class', 'axis grid').attr('transform', `translate(${bounds.left},0)`)
      .call(d3.axisLeft(y).ticks(yTicks).tickSize(-(bounds.right - bounds.left)).tickFormat(v => `${v}%`))
      .call(g => g.selectAll('text').attr('dx', -6));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${bounds.bottom})`)
      .call(d3.axisBottom(x).tickValues(ticks).tickSizeOuter(0).tickPadding(10).tickFormat(formatX));
  }

  function returnDetail(id) {
    const c = byId[id];
    state.returnCategory = id;
    const viewers = state.denominator === 'viewers';
    for (const row of document.querySelectorAll('[data-category]')) {
      row.setAttribute('aria-pressed', String(row.dataset.category === id));
      const r = byId[row.dataset.category], total = viewers ? r.viewers : r.buyers;
      row.querySelector('.initial').style.width = `${100*r.initial/total}%`;
      row.querySelector('.later').style.width = `${100*r.later/total}%`;
      row.querySelector('.initial').textContent = viewers ? '' : `${pct(r.initial,total)}%`;
      row.querySelector('.later').textContent = viewers ? '' : `${pct(r.later,total)}%`;
      const rest = row.querySelector('.no-purchase');
      rest.style.width = viewers ? `${100*(r.viewers-r.buyers)/total}%` : '0%';
      rest.textContent = viewers ? `${pct(r.viewers-r.buyers,total)}% no purchase` : '';
    }
    $('return-bars').dataset.denominator = state.denominator;
    $('returns-title').textContent = viewers
      ? 'With all viewers included, the same buyers become a small share'
      : `A session-only measure misses ${d3.min(categories,r=>100*r.later/r.buyers).toFixed(1)}% to ${d3.max(categories,r=>100*r.later/r.buyers).toFixed(1)}% of the week’s buyers`;
    $('no-purchase-key').hidden = !viewers;
    $('returns-denominator').textContent = viewers
      ? 'Each full bar = 100% of eligible viewers. The buyer counts have not changed. Light gray means no purchase recorded within seven days.'
      : 'Each full bar = 100% of that category’s seven-day buyers, not all viewers.';
    document.querySelectorAll('button[data-denominator]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.denominator === state.denominator)));
    $('return-detail').innerHTML = `<p class="detail-category">${c.label}</p>
      <p class="detail-number">${pct(c.later, viewers ? c.viewers : c.buyers, viewers ? 2 : 1)}<span>%</span></p>
      <p class="detail-explanation">of ${viewers ? 'all eligible viewers' : 'seven-day buyers'} purchased <strong>only in later sessions.</strong></p>
      <p class="detail-count">${count(c.later)} of ${count(viewers ? c.viewers : c.buyers)} ${viewers ? 'eligible viewers' : 'buying users'} in this category. ${viewers ? `The same ${count(c.later)} later-only buyers are ${pct(c.later,c.buyers)}% of the smaller buying group. In total, ${pct(c.buyers,c.viewers,2)}% of viewers bought within the week.` : 'This is not a share of all viewers.'}</p>`;
  }

  function comparisonTable(a, b) {
    const rows = [...new Set([1, 24, 72, state.hour, 168])].sort((x, y) => x-y).map(h =>
      `<tr><th scope="row">${checkpoint(h)}</th><td>${count(a.cumulative[h])} (${pct(a.cumulative[h], a.viewers, 2)}%)</td><td>${count(b.cumulative[h])} (${pct(b.cumulative[h], b.viewers, 2)}%)</td></tr>`).join('');
    return `<table><caption>Buyer counts and shares among ${count(a.viewers)} ${a.label.toLowerCase()} viewers and ${count(b.viewers)} ${b.label.toLowerCase()} viewers.</caption><thead><tr><th scope="col">After first view</th><th scope="col">${a.label}</th><th scope="col">${b.label}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function drawComparison() {
    const a = byId[state.a], b = byId[state.b];
    const chart = makeSvg('curve-chart', 360, {title: `${a.label} and ${b.label}: purchase share over seven days`,
      text: `All eligible viewers are the denominator. At seven days, ${pct(a.buyers, a.viewers, 2)}% of ${a.label.toLowerCase()} viewers and ${pct(b.buyers, b.viewers, 2)}% of ${b.label.toLowerCase()} viewers have a recorded purchase. The full values are in the comparison table below.`});
    const {svg, width, height} = chart;
    const small = width < 570;
    const bounds = {left: small ? 43 : 53, right: width - (small ? 22 : 130), top: 43, bottom: height - 60};
    const x = d3.scaleLinear().domain([0, 168]).range([bounds.left, bounds.right]);
    // Fixed across every category pair: comparisons do not silently rescale the rates.
    const maximum = Math.ceil(d3.max(categories, c => 100 * c.buyers / c.viewers) / 2) * 2;
    const y = d3.scaleLinear().domain([0, maximum]).range([bounds.bottom, bounds.top]);
    axes(svg, x, y, bounds, small ? [0, 24, 72, 120, 168] : [0, 24, 48, 72, 96, 120, 144, 168], h => h === 0 ? '0' : `${h/24}d`);
    svg.append('text').attr('class', 'axis-label').attr('x', bounds.left).attr('y', 20).text('Viewers with a recorded purchase');
    svg.append('text').attr('class', 'axis-label').attr('x', (bounds.left+bounds.right)/2)
      .attr('y', height-9).attr('text-anchor', 'middle').text(small ? 'Days after first observed view' : 'Time since first observed view in category');
    const line = d3.line().x(d => x(d.hour)).y(d => y(d.rate)).curve(d3.curveStepAfter);
    const series = [{c:a, color:C.blue, dash:null}, {c:b, color:C.ink, dash:'6 4'}];
    for (const {c, color, dash} of series) {
      const values = c.cumulative.map((n, hour) => ({hour, rate:100*n/c.viewers}));
      svg.append('path').datum(values).attr('class', 'purchase-line').attr('fill', 'none')
        .attr('stroke', color).attr('stroke-width', 2.8).attr('stroke-dasharray', dash).attr('d', line);
    }
    svg.append('line').attr('class', 'cursor-line').attr('x1', x(state.hour)).attr('x2', x(state.hour))
      .attr('y1', bounds.top).attr('y2', bounds.bottom);
    const labels = series.map(s => ({...s, y:y(100*s.c.buyers/s.c.viewers)})).sort((p,q) => p.y-q.y);
    if (labels[1].y - labels[0].y < 36) {
      labels[0].y = Math.max(bounds.top+8, labels[0].y-20);
      labels[1].y = Math.min(bounds.bottom-8, labels[0].y+38);
    }
    for (const s of labels) {
      const actualY = y(100*s.c.buyers/s.c.viewers);
      const labelX = small ? bounds.right-5 : bounds.right+12;
      const labelY = small ? s.y-12 : s.y-6;
      svg.append('text').attr('class', 'direct-label').attr('x', labelX).attr('y', labelY)
        .attr('text-anchor', small ? 'end' : 'start').style('fill', s.color)
        .style('paint-order', 'stroke').style('stroke', C.paper).style('stroke-width', 4)
        .text(s.c.label);
      if (!small) svg.append('text').attr('class', 'direct-label').attr('x', labelX).attr('y', labelY+20)
        .style('fill', s.color).text(`${pct(s.c.buyers,s.c.viewers,2)}%`);
      svg.append('circle').attr('cx',x(state.hour)).attr('cy',y(100*s.c.cumulative[state.hour]/s.c.viewers))
        .attr('r',4.5).attr('fill',s.color).attr('stroke',C.paper).attr('stroke-width',2);
      if (!small && Math.abs(s.y-actualY)>8) svg.append('line').attr('x1',bounds.right+2).attr('x2',labelX-3)
        .attr('y1',actualY).attr('y2',s.y).attr('stroke',s.color);
    }
    commit(chart);
    $('elapsed-label').textContent = checkpoint(state.hour);
    $('elapsed-hours').setAttribute('aria-valuetext', `${checkpoint(state.hour)} after first observed category view`);
    document.querySelectorAll('[data-hours]').forEach(button => button.setAttribute('aria-pressed', String(+button.dataset.hours === state.hour)));
    $('curve-readout').innerHTML = [a,b].map(c => `<div class="reading"><p class="reading-title">${c.label} · after ${checkpoint(state.hour)}</p><p class="reading-number">${pct(c.cumulative[state.hour],c.viewers,2)}%</p><p class="reading-detail">${count(c.cumulative[state.hour])} buyers / ${count(c.viewers)} viewers</p></div>`).join('');
    $('curve-table').innerHTML = comparisonTable(a,b);
    $('curve-takeaway').textContent = `After ${checkpoint(state.hour)}, ${pct(a.cumulative[state.hour],a.viewers,2)}% of ${a.label.toLowerCase()} viewers and ${pct(b.cumulative[state.hour],b.viewers,2)}% of ${b.label.toLowerCase()} viewers have a recorded purchase. These percentages use all eligible viewers, including those with no purchase in the window.`;
  }

  function distributionTable(c, bins, unit) {
    const rows = bins.map((n,i) => `<tr><th scope="row">${i}–${i+1} ${unit}</th><td>${count(n)}</td><td>${pct(n,c.buyers,2)}%</td></tr>`).join('');
    return `<table><caption>${c.label}: counts per ${unit === 'hours' ? 'hour' : 'minute'}. Intervals include their upper boundary, not their lower boundary. Denominator: ${count(c.buyers)} seven-day buyers.</caption><thead><tr><th scope="col">Elapsed interval</th><th scope="col">Buyers</th><th scope="col">Share of buyers</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function timingGroups(c) {
    return [
      ['Within 1 hour',0,1], ['After 1 hour, within 1 day',1,24],
      ['After 1 day, within 3 days',24,72], ['After 3 days, within 7 days',72,168]
    ].map(([label,lo,hi])=>({label,n:c.cumulative[hi]-c.cumulative[lo]}));
  }

  function drawTimeGroups(c) {
    const groups = timingGroups(c);
    const chart = makeSvg('timing-groups-chart',306,{title:`${c.label}: when the week’s buyers first purchased`,
      text:groups.map(g=>`${g.label}: ${pct(g.n,c.buyers)}%`).join('. ')+'. The four groups account for every seven-day buyer. They have different durations.'});
    const {svg,width} = chart;
    const x=d3.scaleLinear().domain([0,100]).range([1,width-8]);
    groups.forEach((g,i)=>{
      const y=23+i*61, color=i===0?C.blue:i===1?'#566773':C.rust;
      svg.append('text').attr('x',1).attr('y',y).attr('class','group-label').text(g.label);
      svg.append('text').attr('x',width-8).attr('y',y).attr('text-anchor','end').attr('class','group-percent')
        .style('fill',color).text(`${pct(g.n,c.buyers)}%`);
      svg.append('rect').attr('x',1).attr('y',y+10).attr('width',x(100)-1).attr('height',18).attr('fill','#e8e3d9');
      svg.append('rect').attr('class','time-group-bar').attr('data-count',g.n).attr('x',1).attr('y',y+10)
        .attr('width',x(100*g.n/c.buyers)-1).attr('height',18).attr('fill',color)
        .append('title').text(`${g.label}: ${count(g.n)} buyers (${pct(g.n,c.buyers,2)}%)`);
    });
    svg.append('g').attr('class','axis').attr('transform','translate(0,255)')
      .call(d3.axisBottom(x).tickValues([0,25,50,75,100]).tickFormat(v=>`${v}%`).tickSizeOuter(0))
      .call(g=>g.select('.tick:first-of-type text').attr('text-anchor','start'))
      .call(g=>g.select('.tick:last-of-type text').attr('text-anchor','end'));
    svg.append('text').attr('class','axis-label').attr('x',width/2).attr('y',297).attr('text-anchor','middle').text('Share of all seven-day buyers');
    commit(chart);
    $('timing-groups-table').innerHTML=`<table><caption>${c.label}: four non-overlapping groups sum to all ${count(c.buyers)} seven-day buyers. Displayed percentages are rounded.</caption><thead><tr><th scope="col">Elapsed time to first purchase</th><th scope="col">Buyers</th><th scope="col">Share of all buyers</th></tr></thead><tbody>${groups.map(g=>`<tr><th scope="row">${g.label}</th><td>${count(g.n)}</td><td>${pct(g.n,c.buyers,2)}%</td></tr>`).join('')}</tbody></table>`;
  }

  function drawDistribution() {
    const c=byId[state.category], bins=c.minutes;
    drawTimeGroups(c);
    const chart=makeSvg('distribution-chart',306,{title:`${c.label}: the first hour in one-minute intervals`,
      text:`${pct(c.hours[0],c.buyers)}% of all ${count(c.buyers)} seven-day buyers purchased within an hour. Half of all seven-day buyers purchased by ${duration(c.medianHours)}. The mean of ${duration(c.meanHours)} is outside this close-up. Percentages are not renormalized to first-hour buyers.`});
    const {svg,width,height}=chart;
    const bounds={left:43,right:width-12,top:42,bottom:height-55};
    const x=d3.scaleLinear().domain([0,60]).range([bounds.left,bounds.right]);
    // Keep both the denominator and the y-axis fixed across category changes.
    const maximum=Math.ceil(d3.max(categories,r=>100*Math.max(...r.minutes)/r.buyers)/2)*2;
    const y=d3.scaleLinear().domain([0,maximum]).range([bounds.bottom,bounds.top]);
    axes(svg,x,y,bounds,[0,10,20,30,40,50,60],v=>`${v}`,4);
    svg.append('text').attr('class','axis-label').attr('x',bounds.left).attr('y',15).text('Share of all buyers per minute');
    svg.append('text').attr('class','axis-label').attr('x',(bounds.left+bounds.right)/2).attr('y',height-9)
      .attr('text-anchor','middle').text('Minutes after first observed view');
    svg.append('g').selectAll('rect').data(bins).join('rect').attr('class','histogram-bar')
      .attr('x',(n,i)=>x(i)).attr('y',n=>y(100*n/c.buyers))
      .attr('width',Math.max(.6,x(1)-x(0)-.6)).attr('height',n=>bounds.bottom-y(100*n/c.buyers))
      .attr('fill',C.blue).append('title').text((n,i)=>`${i}–${i+1} minutes: ${count(n)} buyers (${pct(n,c.buyers,2)}%)`);
    const median=c.medianHours*60;
    svg.append('line').attr('class','median-marker').attr('x1',x(median)).attr('x2',x(median))
      .attr('y1',bounds.top).attr('y2',bounds.bottom).attr('stroke',C.ink).attr('stroke-dasharray','3 3').attr('stroke-width',1.5);
    svg.append('text').attr('class','marker-label').attr('x',x(median)+7).attr('y',36)
      .style('fill',C.ink).text(`Median: ${median.toFixed(2)} min`);
    const inspect=event=>{
      const [px,py]=d3.pointer(event,svg.node());
      if(px<bounds.left||px>bounds.right||py<bounds.top||py>bounds.bottom)return;
      const i=Math.min(59,Math.floor(x.invert(px)));
      $('bin-readout').textContent=`${c.label}: more than ${i} and up to ${i+1} minutes → ${count(bins[i])} buyers (${pct(bins[i],c.buyers,2)}% of all seven-day buyers).`;
    };
    svg.on('pointermove',inspect).on('pointerdown',inspect);
    commit(chart);
    $('timing-summary').innerHTML=`<div class="timing-stat">Median<strong>${duration(c.medianHours)}</strong><small>Half of buyers purchased by then</small></div><div class="timing-stat mean">Mean<strong>${duration(c.meanHours)}</strong><small>Later purchases pull this upward</small></div><div class="timing-stat">Both panels follow<strong>${count(c.buyers)} buyers</strong><small>Purchases observed within seven days</small></div>`;
    $('early-description').textContent=`${pct(c.hours[0],c.buyers)}% of all seven-day buyers are in this close-up. The other ${pct(c.buyers-c.hours[0],c.buyers)}% purchased later. Each bar covers one minute.`;
    $('distribution-detail').textContent=`${pct(c.hours[0],c.buyers)}% of ${c.label.toLowerCase()} buyers purchased within one hour. But ${pct(c.buyers-c.cumulative[24],c.buyers)}% took more than a day. These later times help explain why the mean is ${duration(c.meanHours)} even though the median is ${duration(c.medianHours)}. The mean falls beyond the first-hour close-up.`;
    $('bin-readout').textContent='Point to a minute bar, or read the tables below, for exact counts.';
    $('distribution-table').innerHTML=distributionTable(c,bins,'minutes');
  }

  function syncCategories() {
    if(state.a===state.b) state.b=categories.find(c=>c.id!==state.a).id;
    $('category-a').value=state.a; $('category-b').value=state.b;
    [...$('category-a').options].forEach(o=>o.disabled=o.value===state.b);
    [...$('category-b').options].forEach(o=>o.disabled=o.value===state.a);
  }

  try {
    document.querySelectorAll('[data-category]').forEach(button=>button.addEventListener('click',()=>returnDetail(button.dataset.category)));
    document.querySelectorAll('button[data-denominator]').forEach(button=>button.addEventListener('click',()=>{
      state.denominator=button.dataset.denominator;returnDetail(state.returnCategory);
    }));
    $('category-a').addEventListener('change',event=>{state.a=event.target.value;syncCategories();drawComparison();});
    $('category-b').addEventListener('change',event=>{state.b=event.target.value;syncCategories();drawComparison();});
    $('elapsed-hours').addEventListener('input',event=>{state.hour=+event.target.value;drawComparison();});
    document.querySelectorAll('[data-hours]').forEach(button=>button.addEventListener('click',()=>{
      state.hour=+button.dataset.hours; $('elapsed-hours').value=state.hour; drawComparison();
    }));
    $('distribution-category').addEventListener('change',event=>{state.category=event.target.value;drawDistribution();});
    syncCategories();drawComparison();drawDistribution();returnDetail('furniture');
    document.querySelectorAll('button,input,select').forEach(control=>control.disabled=false);
    // Reapply option restrictions after enabling the parent selects.
    syncCategories();
    $('script-status').hidden=true;
    document.documentElement.dataset.ready='true';
    let scheduled;
    let previousWidth=$('curve-chart').clientWidth;
    const observer=new ResizeObserver(()=>{
      const width=$('curve-chart').clientWidth;
      if(Math.abs(width-previousWidth)<1) return;
      previousWidth=width;
      cancelAnimationFrame(scheduled);
      scheduled=requestAnimationFrame(()=>{drawComparison();drawDistribution();});
    });
    observer.observe($('curve-chart'));
    document.fonts.ready.then(()=>{drawComparison();drawDistribution();});
  } catch(error) {
    console.error(error);
    $('script-status').hidden=false;
    $('script-status').textContent='Interactive controls could not load. Reload the page, or use the default charts and data tables.';
    document.querySelectorAll('button,input,select').forEach(control=>control.disabled=true);
  }
})();
