"use strict";
(() => {
  const data = JSON.parse(document.getElementById("article-data").textContent);
  const byId = id => document.getElementById(id);
  const count = n => n.toLocaleString("en-US");
  const percent = (n,d) => d ? (100*n/d).toFixed(1)+"%" : "—";
  const display = c => c==="All" ? "Whole store" : c==="Unknown" ? "Missing department" : c[0].toUpperCase()+c.slice(1).replaceAll("_"," ");
  const months = data.sales.filter(r=>r.cat==="All" && r.month!=="All").sort((a,b)=>a.month.localeCompare(b.month));
  const monthLabel = m => m==="All" ? "All seven months" : new Date(m+"-02T12:00:00Z").toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
  const categories = [...new Set(data.sales.map(r=>r.cat))].filter(c=>c!=="All").sort();
  const el = (tag,cls,txt) => {const e=document.createElement(tag); if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
  function options(id,items,label,value) {
    const s=byId(id);s.replaceChildren(...items.map(k=>new Option(label(k),k)));s.value=value;
  }
  function svgNode(tag,attrs) {
    const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
    Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n;
  }
  const salesIndex = new Map(data.sales.map(r=>[[r.cat,r.month].join("|"),r]));
  const salesRow = (c,m) => salesIndex.get(c+"|"+m) || {sales:0,orders:0};
  const money = v => v.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  const short = v => Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1}).format(v);
  let salesMode="monthly", activeMonth=null;
  function renderSales(){
    const cat=byId("sales-cat").value, total=salesRow(cat,"All"), host=byId("sales-chart");
    const monthly=salesMode==="monthly";
    byId("sales-value").textContent=money(total.sales);
    byId("sales-orders").textContent=count(total.orders);
    byId("monthly-sales").setAttribute("aria-pressed",String(monthly));
    byId("compare-sales").setAttribute("aria-pressed",String(!monthly));
    byId("sales-scope").textContent=monthly ? display(cat)+" · Monthly sales in recorded price units" :
      "Sales across all seven months · Select a category to update the totals above.";
    host.replaceChildren();
    const rows=monthly ? months.map(({month})=>({label:monthLabel(month),...salesRow(cat,month)})) :
      categories.map(c=>({label:display(c),...salesRow(c,"All")})).sort((a,b)=>b.sales-a.sales);
    const max=Math.max(1,...rows.map(r=>r.sales));
    if(monthly){
      const plot=el("div","trend-plot sales-plot");
      const magnitude=10**Math.floor(Math.log10(max/4));
      const step=Math.ceil(max/4/magnitude)*magnitude, ceiling=step*4;
      for(let i=0;i<=4;i++){
        const grid=el("div","trend-grid");grid.style.bottom=i*25+"%";grid.append(el("span","",short(step*i)));plot.append(grid);
      }
      const svg=svgNode("svg",{viewBox:"0 0 100 100",preserveAspectRatio:"none","aria-hidden":true});
      const points=rows.map((r,i)=>[100*i/(rows.length-1),100*r.sales/ceiling]);
      svg.append(svgNode("polyline",{points:points.map(([x,y])=>x+","+(100-y)).join(" "),fill:"none",stroke:"#2453a6","stroke-width":3,"vector-effect":"non-scaling-stroke"}));plot.append(svg);
      const shownMonth = activeMonth ?? rows.findIndex(r=>r.sales===max);
      rows.forEach((r,i)=>{
        const [x,y]=points[i],button=el("button","trend-point");
        button.style.left=x+"%";button.style.bottom=y+"%";
        button.title=r.label+" · "+money(r.sales)+" sales · "+count(r.orders)+" orders";
        button.setAttribute("aria-label",button.title);
        button.setAttribute("aria-pressed",String(i===shownMonth));
        if(i===shownMonth){
          const value=el("span","sales-point-label",short(r.sales));
          value.style.left=x+"%";value.style.bottom=y+"%";
          value.dataset.position=i===0?"start":i===rows.length-1?"end":"middle";
          plot.append(value);
        }
        button.onclick=()=>{activeMonth=i;renderSales();host.querySelectorAll("button")[i].focus({preventScroll:true})};
        const tick=el("span","trend-month",r.label.slice(0,3));tick.style.left=x+"%";plot.append(button,tick);
      });
      host.append(plot);
      const r=activeMonth===null ? rows.find(r=>r.sales===max) : rows[activeMonth];
      byId("sales-note").textContent=(activeMonth===null?"Highest monthly sales · ":"")+r.label+" · "+money(r.sales)+" in sales across "+count(r.orders)+" orders.";
    } else {
      for(const r of rows){
        const b=bar(r.label,short(r.sales),r.sales/max,r.label+" · "+money(r.sales)+" in sales");
        b.setAttribute("aria-pressed",String(r.cat===cat));
        b.onclick=()=>{byId("sales-cat").value=r.cat;renderSales();host.querySelector('[aria-pressed=true]').focus({preventScroll:true})};
        host.append(b);
      }
      const lead=rows[0];byId("sales-note").textContent=lead.label+" accounted for "+percent(lead.sales,salesRow("All","All").sales)+" of recorded storewide sales.";
    }
    const table=el("table"),heading=table.insertRow();
    [monthly?"Month":"Category","Sales","Orders"].forEach(s=>heading.append(el("th","",s)));
    for(const r of rows){const tr=table.insertRow();[r.label,money(r.sales),count(r.orders)].forEach(t=>tr.insertCell().textContent=t)}
    byId("funnel-table").replaceChildren(table);
  }
  function bar(label,value,fraction,title){
    const b=el("button","storebar");b.type="button";b.title=title;
    const rail=el("span","store-rail"),fill=el("i");fill.style.width=100*fraction+"%";rail.append(fill);
    b.append(el("span","",label),rail,el("strong","",value));return b;
  }

  function renderSessionOutcomes(){
    const category=byId("session-category").value;
    const rows=Object.entries(data.outcomes[category]).sort((a,b)=>b[1]-a[1]);
    const total=rows.reduce((sum,[,n])=>sum+n,0);
    const label=category==="All"?"across the store":"with events in "+display(category);
    byId("session-base").textContent=count(total)+" recorded sessions "+label+" · October 2019 to April 2020";
    const body=byId("session-rows");
    body.replaceChildren();
    for(const [name,n] of rows){
      const row=body.insertRow(), header=el("th","",name);
      header.scope="row";row.append(header);
      if(name.startsWith("Purchase")) row.className="with-purchase";
      row.insertCell().textContent=count(n);
      const cell=row.insertCell(), rail=el("span","outcome-rail"), fill=el("i");
      rail.setAttribute("aria-hidden","true");fill.style.width=(100*n/total)+"%";rail.append(fill);
      cell.append(rail,el("span","",n>0 && n/total<0.001?"<0.1%":percent(n,total)));
    }
    const purchases=rows.filter(([name])=>name.startsWith("Purchase")).reduce((sum,[,n])=>sum+n,0);
    const without=data.outcomes[category]["Purchase without earlier cart"] || 0;
    byId("session-insight").textContent=purchases
      ? "Of "+count(purchases)+" purchasing sessions "+label+", "+count(without)+" ("+percent(without,purchases)+") had no earlier recorded cart"+(category==="All"?".":" in this category.")+" Requiring a cart step would leave those purchases out of a funnel."
      : "This category has no recorded purchasing sessions.";
  }
  options("session-category",["All",...Object.keys(data.outcomes).filter(c=>c!=="All").sort()],c=>c==="All"?"All categories":display(c),"All");
  byId("session-category").onchange=renderSessionOutcomes;
  renderSessionOutcomes();

  const cutoffs=[3600,86400,172800,259200,345600,432000,518400,604800];
  const cutoffLabel=s=>s===3600?"1 hour":s===86400?"24 hours":(s/86400)+" days";
  function timing(){
    const records=data.timing.filter(r=>r.category===byId("timing-cat").value).sort((a,b)=>a.seconds-b.seconds);
    const selected=records.find(r=>r.seconds===Number(byId("cutoff").value));
    const host=byId("timing-chart"),plot=el("div","trend-plot sales-plot");host.replaceChildren(plot);
    for(const rate of [0,25,50,75,100]){
      const grid=el("div","trend-grid");grid.style.bottom=rate+"%";grid.append(el("span","",rate+"%"));plot.append(grid);
    }
    const svg=svgNode("svg",{viewBox:"0 0 100 100",preserveAspectRatio:"none","aria-hidden":true});
    const xy=r=>[100*r.seconds/604800,100*r.buyersBy/r.buyers];
    svg.append(svgNode("polyline",{points:records.map(r=>{const [x,y]=xy(r);return x+","+(100-y)}).join(" "),fill:"none",stroke:"#2453a6","stroke-width":3,"vector-effect":"non-scaling-stroke"}));plot.append(svg);
    for(const r of records.filter(r=>cutoffs.includes(r.seconds))){
      const [x,y]=xy(r),b=el("button","trend-point");b.style.left=x+"%";b.style.bottom=y+"%";
      b.title=cutoffLabel(r.seconds)+" · "+percent(r.buyersBy,r.buyers);b.setAttribute("aria-label",b.title);b.setAttribute("aria-pressed",String(r.seconds===selected.seconds));
      b.onclick=()=>{byId("cutoff").value=r.seconds;timing();byId("cutoff").focus({preventScroll:true})};plot.append(b);
    }
    for(let day=0;day<=7;day++){
      const label=el("span","trend-month",day===7?"7 days":String(day));label.style.left=100*day/7+"%";plot.append(label);
    }
    const later=selected.buyers-selected.buyersBy;
    byId("timing-note").textContent="By "+cutoffLabel(selected.seconds)+", "+count(selected.buyersBy)+" of "+count(selected.buyers)+" seven-day buyers had purchased. "+count(later)+" ("+percent(later,selected.buyers)+") fell outside that cutoff.";
    const table=el("table"),header=table.insertRow();["Elapsed time","Buyers so far","Share of seven-day buyers"].forEach(t=>header.append(el("th","",t)));
    records.filter(r=>cutoffs.includes(r.seconds)).forEach(r=>{const tr=table.insertRow();[cutoffLabel(r.seconds),count(r.buyersBy),percent(r.buyersBy,r.buyers)].forEach(t=>tr.insertCell().textContent=t)});
    byId("timing-table").replaceChildren(table);
  }
  for(const id of ["sales-cat","timing-cat"])options(id,["All",...categories],display,"All");
  options("cutoff",cutoffs,cutoffLabel,86400);
  byId("sales-cat").onchange=()=>{activeMonth=null;renderSales()};
  byId("monthly-sales").onclick=()=>{salesMode="monthly";renderSales()};
  byId("compare-sales").onclick=()=>{salesMode="compare";renderSales()};
  byId("timing-cat").onchange=byId("cutoff").onchange=timing;
  document.querySelectorAll("button:disabled, select:disabled").forEach(e=>e.disabled=false);
  renderSales();window.renderJourneyFlow(data.journey);window.renderAudienceChart(data.audience);window.renderPriceChart(data.prices);window.renderBrandPairs(data.brandPairs);window.renderProductPairs(data.pairs);timing();
  window.renderDepartmentPrices(data.departmentPrices);
  document.documentElement.dataset.ready="true";
  if (!window.prerenderCharts) window.enhanceVizControls?.();
})();
