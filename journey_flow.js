// The host calls renderJourneyFlow(full_flow.json) after mounting #journey-flow.
window.renderJourneyFlow = function renderJourneyFlow(data) {
  const host = document.getElementById('journey-flow');
  if (!host) return;
  const labels = {
    view: 'First product view', sameCart: 'Carted viewed item', otherCart: 'Carted another item',
    mixedCart: 'Multiple or unclear items', noCart: 'No preceding cart', tie: 'Cart and purchase tied',
    again: 'Carted again', noMore: 'No further cart', bypass: 'No ordered cart step',
    original: 'Bought viewed item', other: 'Bought only other items', none: 'No purchase in 7 days',
    unknownBuy: 'Purchased unidentified item'
  };
  const stages = [['view'], ['sameCart','otherCart','mixedCart','tie','noCart'],
    ['again','noMore','bypass'], ['original','other','unknownBuy','none']];
  const titles = ['First view', 'First cart before purchase', 'Further cart activity', 'Seven-day outcome'];
  const colors = ['#2f6875','#368074','#9c602a','#59689a'];
  const fmt = new Intl.NumberFormat('en-US');
  const rows = data.rows;
  const make = (tag, parent, value) => {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    parent.appendChild(el);
    return el;
  };
  host.replaceChildren();
  const controls = make('div',host);
  controls.className = 'filters';
  function selector(title, values, first) {
    const select = make('select', make('label', controls, title));
    select.add(new Option(first,''));
    values.forEach(v => select.add(new Option(labels[v] || v,v)));
    select.addEventListener('change',draw);
    return select;
  }
  const categories = selector('First-view category', [...new Set(rows.map(r=>r.category))].sort(), 'All categories');
  const months = selector('Month of first view', [...new Set(rows.map(r=>r.month))].sort(), 'All months');
  const branch = selector('Trace a branch', stages.slice(1).flat().filter(k=>rows.some(r=>[r.cart,r.again,r.outcome].includes(k))), 'All journeys');
  const summary = make('p',host);
  summary.setAttribute('aria-live','polite');
  const scroll = make('div',host);
  scroll.style.overflowX='auto';
  scroll.tabIndex=0;
  scroll.setAttribute('role','region');
  scroll.setAttribute('aria-label','Shopping journey chart, scroll horizontally on small screens');
  const ns='http://www.w3.org/2000/svg';
  function svg(tag, parent, attrs, value) {
    const el=document.createElementNS(ns,tag);
    for (const [key,v] of Object.entries(attrs)) el.setAttribute(key,v);
    if(value!==undefined) el.textContent=value;
    parent.appendChild(el);
    return el;
  }
  const notes=make('details',host);
  make('summary',notes,'How to read the journey');
  make('p',notes,'Each shopper starts at their first recorded view of one identifiable product, with a full seven days of follow-up. Simultaneous conflicting entry events are excluded. The category and month refer to that view. Ribbon width shows shopper count. Select a branch to see only shoppers on that path.');
  make('p',notes,'Carted again means another cart addition at a later timestamp before the first purchase, for any product. No preceding cart includes purchases without an earlier observed cart and shoppers with no cart or purchase. A cart and purchase logged at the same earliest cart time have uncertain order. Buying both the viewed item and another item counts as buying the viewed item.');
  const details=make('details',host);
  make('summary',details,'Exact shopper counts by path');
  const wrap=make('div',details);
  wrap.style.overflowX='auto';
  const table=make('table',wrap);
  function draw(){
    const eligible=rows.filter(r=>(!categories.value||r.category===categories.value)&&(!months.value||r.month===months.value));
    const totals=new Map();
    const paths=new Map();
    let total=0;
    for(const r of eligible){
      const p=['view',r.cart,r.again,r.outcome];
      if(branch.value&&!p.includes(branch.value)) continue;
      total+=r.n;
      for(const k of p) totals.set(k,(totals.get(k)||0)+r.n);
      const key=p.join('|');
      paths.set(key,(paths.get(key)||0)+r.n);
    }
    summary.textContent=total ? fmt.format(total)+' shoppers'+(branch.value?' on the selected branch.': ' followed from their first product view.') : 'No shoppers match this selection.';
    scroll.replaceChildren();
    table.replaceChildren();
    if(!total) return;
    const ordered=[...paths].sort((a,b)=>b[1]-a[1]);
    const tr=make('tr',make('thead',table));
    [...titles.slice(1),'Shoppers'].forEach(v=>make('th',tr,v).scope='col');
    const body=make('tbody',table);
    for(const [key,n] of ordered){
      const row=make('tr',body);
      key.split('|').slice(1).forEach(k=>make('td',row,labels[k]));
      make('td',row,fmt.format(n));
    }
    const chart=svg('svg',scroll,{viewBox:'0 0 1020 435',role:'img','aria-label':summary.textContent+' Exact counts follow in the path table.'});
    chart.style.cssText='width:100%;min-width:800px;display:block;font:14px system-ui,sans-serif';
    const positions=new Map();
    const scale=210/total;
    stages.forEach((stage,i)=>{
      const keys=stage.filter(k=>totals.has(k));
      let y=68+(350-(210+32*(keys.length-1)))/2;
      const x=12+i*270;
      svg('text',chart,{x,y:25,'font-weight':'bold'},titles[i]);
      for(const k of keys){
        positions.set(k,{x,y,inY:y,outY:y,h:totals.get(k)*scale});
        y+=totals.get(k)*scale+32;
      }
    });
    for(let i=0;i<3;i++){
      const links=new Map();
      for(const [key,n] of paths){
        const p=key.split('|'), pair=p[i]+'|'+p[i+1];
        links.set(pair,(links.get(pair)||0)+n);
      }
      for(const a of stages[i]) for(const b of stages[i+1]){
        const n=links.get(a+'|'+b);
        if(!n) continue;
        const s=positions.get(a),t=positions.get(b),x=s.x+9,m=(x+t.x)/2,y=s.outY,z=t.inY,h=n*scale;
        const path=svg('path',chart,{d:`M${x},${y} C${m},${y} ${m},${z} ${t.x},${z} v${h} C${m},${z+h} ${m},${y+h} ${x},${y+h} Z`,fill:colors[i],'fill-opacity':0.32});
        svg('title',path,{},labels[a]+' → '+labels[b]+': '+fmt.format(n)+' shoppers');
        s.outY+=h;t.inY+=h;
      }
    }
    stages.forEach((stage,i)=>stage.filter(k=>positions.has(k)).forEach(k=>{
      const {x,y,h}=positions.get(k);
      svg('rect',chart,{x,y,width:9,height:h,fill:colors[i]});
      const attrs={x:x+13,y:y+h/2-2,stroke:'white','stroke-width':3,'paint-order':'stroke','stroke-linejoin':'round',fill:'#19312e'};
      svg('text',chart,attrs,labels[k]);
      svg('text',chart,{...attrs,y:y+h/2+13,'font-size':12},fmt.format(totals.get(k)));
    }));
  }
  draw();
};
