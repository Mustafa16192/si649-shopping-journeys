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
  const state = {a: 'electronics', b: 'furniture', hour: 168, category: 'electronics', window: 'week'};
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
    for (const row of document.querySelectorAll('[data-category]')) {
      row.setAttribute('aria-pressed', String(row.dataset.category === id));
    }
    $('return-detail').innerHTML = `<p class="detail-category">${c.label}</p>
      <p class="detail-number">${pct(c.later, c.buyers)}<span>%</span></p>
      <p class="detail-explanation">of seven-day buyers purchased <strong>only in later sessions.</strong></p>
      <p class="detail-count">${count(c.later)} of ${count(c.buyers)} buying users in this category. This is not a share of all viewers.</p>`;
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
  }

  function distributionTable(c, bins, unit) {
    const rows = bins.map((n,i) => `<tr><th scope="row">${i}–${i+1} ${unit}</th><td>${count(n)}</td><td>${pct(n,c.buyers,2)}%</td></tr>`).join('');
    return `<table><caption>${c.label}: counts per ${unit === 'hours' ? 'hour' : 'minute'}. Intervals include their upper boundary, not their lower boundary. Denominator: ${count(c.buyers)} seven-day buyers.</caption><thead><tr><th scope="col">Elapsed interval</th><th scope="col">Buyers</th><th scope="col">Share of buyers</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function drawDistribution() {
    const c = byId[state.category], isHour = state.window === 'hour';
    const bins = isHour ? c.minutes : c.hours;
    const factor = isHour ? 60 : 1;
    const xmax = isHour ? 60 : 168;
    const chart = makeSvg('distribution-chart', 340, {title: `${c.label}: distribution of elapsed time to first purchase`,
      text: `Among ${count(c.buyers)} seven-day buyers, the mean is ${duration(c.meanHours)} and the median is ${duration(c.medianHours)}. ${pct(c.hours[0],c.buyers)}% purchased within one hour. ${isHour ? 'This is a first-hour zoom, not a new denominator.' : 'Each bar is one hour.'} Exact counts are available in the table below.`});
    const {svg,width,height} = chart, small = width < 570;
    const bounds = {left:small?43:53,right:width-22,top:52,bottom:height-55};
    const x = d3.scaleLinear().domain([0,xmax]).range([bounds.left,bounds.right]);
    // A minute and an hour are different bin widths. Fit the selected bin size,
    // while keeping every percentage's denominator fixed at all seven-day buyers.
    const tickStep=isHour?2:10;
    const ymax = Math.max(tickStep,Math.ceil(100 * Math.max(...bins) / c.buyers / tickStep)*tickStep);
    const y = d3.scaleLinear().domain([0,ymax]).range([bounds.bottom,bounds.top]);
    axes(svg,x,y,bounds,isHour?[0,10,20,30,40,50,60]:(small?[0,24,72,120,168]:[0,24,48,72,96,120,144,168]),
      v => isHour ? `${v}` : (v === 0 ? '0' : `${v/24}d`),4);
    svg.append('text').attr('class','axis-label').attr('x',bounds.left).attr('y',19).text(`Share of seven-day buyers per ${isHour?'minute':'hour'}`);
    svg.append('text').attr('class','axis-label').attr('x',(bounds.left+bounds.right)/2).attr('y',height-7)
      .attr('text-anchor','middle').text(`${isHour?'Minutes':'Days'} after first observed view`);
    if (!isHour) {
      svg.append('rect').attr('x',x(24)).attr('y',bounds.top).attr('width',x(168)-x(24)).attr('height',bounds.bottom-bounds.top).attr('fill',C.rust).attr('opacity',.045);
      svg.append('line').attr('x1',x(24)).attr('x2',x(24)).attr('y1',bounds.top).attr('y2',bounds.bottom).attr('stroke',C.rule).attr('stroke-dasharray','3 4');
      svg.append('text').attr('class','marker-label').attr('x',Math.max(x(24)+10,bounds.left+95)).attr('y',39)
        .style('fill',C.rust).text(`${pct(c.buyers-c.cumulative[24],c.buyers)}% after day one`);
    }
    svg.append('g').selectAll('rect').data(bins).join('rect').attr('class','histogram-bar')
      .attr('x',(n,i)=>x(i)).attr('y',n=>y(100*n/c.buyers))
      .attr('width',Math.max(.6,x(1)-x(0)-.55)).attr('height',n=>bounds.bottom-y(100*n/c.buyers))
      .attr('fill',C.blue).append('title').text((n,i)=>`${i}–${i+1} ${isHour?'minutes':'hours'}: ${count(n)} buyers (${pct(n,c.buyers,2)}%)`);
    const markers = [{name:'Median',hours:c.medianHours,color:C.ink,dash:'3 3'}, {name:'Mean',hours:c.meanHours,color:C.rust,dash:null}];
    markers.forEach((marker,i)=>{
      const value = marker.hours*factor;
      if (value>xmax) return;
      svg.append('line').attr('x1',x(value)).attr('x2',x(value)).attr('y1',bounds.top).attr('y2',bounds.bottom)
        .attr('stroke',marker.color).attr('stroke-width',1.3).attr('stroke-dasharray',marker.dash)
        .attr('opacity',marker.name==='Median'&&!isHour?.4:1);
      const labelX = Math.min(bounds.right-48, Math.max(bounds.left+7, x(value)+7));
      svg.append('text').attr('class','marker-label').attr('x',labelX).attr('y',bounds.top+18+i*23)
        .style('fill',marker.color).text(marker.name);
    });
    if (!isHour) {
      const labelX=bounds.left+(small?68:170),labelY=bounds.top+110;
      svg.append('path').attr('d',`M${x(.5)},${y(100*c.hours[0]/c.buyers)+5} L${labelX-12},${labelY-5}`)
        .attr('fill','none').attr('stroke',C.blue).attr('stroke-width',.8);
      svg.append('text').attr('class','marker-label').attr('x',labelX).attr('y',labelY)
        .style('fill',C.blue).text(`${pct(c.hours[0],c.buyers)}% in the first hour`);
    }
    const inspect = event => {
      const [px] = d3.pointer(event,svg.node());
      const i = Math.max(0,Math.min(bins.length-1,Math.floor(x.invert(px))));
      $('bin-readout').textContent = `${c.label}: more than ${i} and up to ${i+1} ${isHour?'minutes':'hours'} → ${count(bins[i])} buyers (${pct(bins[i],c.buyers,2)}% of all seven-day buyers).`;
    };
    svg.on('pointermove',inspect).on('pointerdown',inspect);
    commit(chart);
    const omitted = c.buyers-c.hours[0];
    $('timing-summary').innerHTML = `<div class="timing-stat mean">Mean<strong>${duration(c.meanHours)}</strong><small>All elapsed times averaged</small></div><div class="timing-stat">Median<strong>${duration(c.medianHours)}</strong><small>Half purchased by this point</small></div><div class="timing-stat">Same denominator<strong>${count(c.buyers)} buyers</strong></div>`;
    $('distribution-detail').textContent = isHour
      ? `${pct(c.hours[0],c.buyers)}% of this buying group purchased in the first hour. ${pct(omitted,c.buyers)}% (${count(omitted)} buyers) lie outside this zoom. The mean, ${duration(c.meanHours)}, is outside the visible time window.`
      : `${pct(c.hours[0],c.buyers)}% purchased in the first hour; ${pct(c.buyers-c.cumulative[24],c.buyers)}% first purchased after a day. Zoom into the first hour to see the early concentration.`;
    $('bin-note').textContent = `Each bar covers one ${isHour?'minute':'hour'}. ${isHour?'The vertical axis rescales for one-minute bins; percentages still use all seven-day buyers.':'Use “First hour” to see one-minute bins.'} Mean and median markers use exact event times, not bin midpoints.`;
    $('bin-readout').textContent = 'Point to a bar, or read the table below, for exact interval counts.';
    $('distribution-table').innerHTML = distributionTable(c,bins,isHour?'minutes':'hours');
    document.querySelectorAll('[data-window]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.window===state.window)));
  }

  function syncCategories() {
    if(state.a===state.b) state.b=categories.find(c=>c.id!==state.a).id;
    $('category-a').value=state.a; $('category-b').value=state.b;
    [...$('category-a').options].forEach(o=>o.disabled=o.value===state.b);
    [...$('category-b').options].forEach(o=>o.disabled=o.value===state.a);
  }

  try {
    document.querySelectorAll('[data-category]').forEach(button=>button.addEventListener('click',()=>returnDetail(button.dataset.category)));
    $('category-a').addEventListener('change',event=>{state.a=event.target.value;syncCategories();drawComparison();});
    $('category-b').addEventListener('change',event=>{state.b=event.target.value;syncCategories();drawComparison();});
    $('elapsed-hours').addEventListener('input',event=>{state.hour=+event.target.value;drawComparison();});
    document.querySelectorAll('[data-hours]').forEach(button=>button.addEventListener('click',()=>{
      state.hour=+button.dataset.hours; $('elapsed-hours').value=state.hour; drawComparison();
    }));
    $('distribution-category').addEventListener('change',event=>{state.category=event.target.value;drawDistribution();});
    document.querySelectorAll('[data-window]').forEach(button=>button.addEventListener('click',()=>{state.window=button.dataset.window;drawDistribution();}));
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
