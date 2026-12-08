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
  const short = v => Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(v);
  let salesMode="monthly", activeMonth=null;
  function drawMonthly(host,rows,max,selected,valueOf,describe,xTitle,yTitle,onSelect){
    const plot=el("div","trend-plot sales-plot");
    const magnitude=10**Math.floor(Math.log10(max/4));
    const step=Math.ceil(max/4/magnitude)*magnitude, ceiling=step*4;
    for(let i=0;i<=4;i++){
      const grid=el("div","trend-grid");grid.style.bottom=i*25+"%";grid.append(el("span","",short(step*i)));plot.append(grid);
    }
    const svg=svgNode("svg",{viewBox:"0 0 100 100",preserveAspectRatio:"none","aria-hidden":true});
    const points=rows.map((r,i)=>[100*i/(rows.length-1),100*valueOf(r)/ceiling]);
    svg.append(svgNode("polyline",{points:points.map(([x,y])=>x+","+(100-y)).join(" "),fill:"none",stroke:"#2453a6","stroke-width":3,"vector-effect":"non-scaling-stroke"}));plot.append(svg);
    const shownMonth = selected ?? rows.findIndex(r=>valueOf(r)===max);
    rows.forEach((r,i)=>{
      const [x,y]=points[i],button=el("button","trend-point");
      button.style.left=x+"%";button.style.bottom=y+"%";
      button.title=describe(r);
      button.setAttribute("aria-label",button.title);
      button.setAttribute("aria-pressed",String(i===shownMonth));
      if(i===shownMonth){
        const value=el("span","sales-point-label",short(valueOf(r)));
        value.style.left=x+"%";value.style.bottom=y+"%";
        value.dataset.position=i===0?"start":i===rows.length-1?"end":"middle";
        plot.append(value);
      }
      button.onclick=()=>{onSelect(i);host.querySelectorAll("button")[i].focus({preventScroll:true})};
      const tick=el("span","trend-month",(i===0 || r.label.startsWith("Jan")) ? r.label : r.label.slice(0,3));tick.style.left=x+"%";plot.append(button,tick);
    });
    host.append(el("div","sales-value-axis",yTitle),
      plot,el("div","sales-month-axis",xTitle));
  }
  const visitsByCategory = new Map([["All",data.visits]]);
  for(const row of data.departmentVisits){
    if(!visitsByCategory.has(row.cat)) visitsByCategory.set(row.cat,[]);
    visitsByCategory.get(row.cat).push(row);
  }
  const visitTotals = new Map(Array.from(visitsByCategory,([cat,rows])=>[cat,{
    cat,label:display(cat),n:rows.reduce((n,r)=>n+r.n,0),purchased:rows.reduce((n,r)=>n+r.purchased,0)
  }]));
  const visitRanking = Array.from(visitTotals.values()).filter(r=>r.cat!=="All").sort((a,b)=>b.n-a.n);
  let visitsMode="monthly";
  function describeVisit(r){
    return r.label+" · "+count(r.n)+" visits · "+count(r.purchased)+" included a purchase ("+percent(r.purchased,r.n)+").";
  }
  function renderVisits(selected=null){
    const cat=byId("visits-cat").value, total=visitTotals.get(cat), monthly=visitsMode==="monthly";
    const host=byId("visits-chart");
    host.replaceChildren();
    byId("visits-total").textContent=count(total.n);
    byId("visits-total-scope").textContent=total.label+" · Seven months";
    byId("visits-buyers").textContent=count(total.purchased);
    byId("visits-conversion").textContent=percent(total.purchased,total.n)+(cat==="All"?" of all visits":" of visits to this department");
    byId("monthly-visits").setAttribute("aria-pressed",String(monthly));
    byId("compare-visits").setAttribute("aria-pressed",String(!monthly));
    byId("visits-store-finding").hidden=cat!=="All"||!monthly;
    let rows;
    if(monthly){
      const records=new Map(visitsByCategory.get(cat).map(r=>[r.month,r]));
      rows=months.map(({month})=>({n:0,purchased:0,...records.get(month),label:monthLabel(month)}));
      const peak=rows.reduce((a,b)=>a.n>=b.n?a:b);
      drawMonthly(host,rows,Math.max(1,peak.n),selected,r=>r.n,describeVisit,
        "Month visit began","Recorded visits (sessions)",renderVisits);
      byId("visits-scope").textContent=total.label+" · Select a month to see its visits and purchase rate.";
      byId("visits-note").textContent=(selected===null?"Most visits · ":"")+describeVisit(selected===null?peak:rows[selected]);
    }else{
      rows=visitRanking;
      byId("visits-scope").textContent="Departments ranked by visits across all seven months. A visit can include multiple departments.";
      const headings=el("div","sales-ranking-headings");
      headings.append(el("span","","Visited department"),el("span","","Recorded visits (sessions)"));
      host.append(headings);
      for(const row of rows){
        const button=bar(row.label,short(row.n),row.n/rows[0].n,describeVisit(row));
        button.setAttribute("aria-pressed",String(row.cat===cat));
        button.onclick=()=>{
          byId("visits-cat").value=row.cat;
          renderVisits();
          host.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        };
        host.append(button);
      }
      byId("visits-note").textContent=describeVisit(cat==="All"?rows[0]:total);
    }
    const table=el("table"),head=table.insertRow();
    for(const label of [monthly?"Month":"Visited department","Visits","Visits with a purchase","Purchase rate"]) head.append(el("th","",label));
    for(const r of rows){
      const row=table.insertRow();
      for(const value of [r.label,count(r.n),count(r.purchased),percent(r.purchased,r.n)]) row.insertCell().textContent=value;
    }
    byId("visits-table").replaceChildren(table);
  }
  function initVisits(){
    options("visits-cat",["All",...visitRanking.map(r=>r.cat).sort()],display,"All");
    byId("visits-cat").onchange=()=>renderVisits();
    byId("monthly-visits").onclick=()=>{visitsMode="monthly";renderVisits()};
    byId("compare-visits").onclick=()=>{visitsMode="compare";renderVisits()};
    renderVisits();
    for(const view of ["sales","visits"]){
      byId("view-"+view).onclick=()=>{
        for(const option of ["sales","visits"]){
          byId(option+"-panel").hidden=option!==view;
          byId("view-"+option).setAttribute("aria-pressed",String(option===view));
        }
      };
    }
  }
  function renderSales(){
    const cat=byId("sales-cat").value, total=salesRow(cat,"All"), host=byId("sales-chart");
    const monthly=salesMode==="monthly";
    byId("sales-value").textContent=short(total.sales);
    byId("sales-exact-total").textContent=display(cat)+" · "+money(total.sales)+" recorded price units across "+count(total.orders)+" purchasing sessions.";
    byId("sales-orders").textContent=count(total.orders);
    byId("monthly-sales").setAttribute("aria-pressed",String(monthly));
    byId("compare-sales").setAttribute("aria-pressed",String(!monthly));
    byId("sales-scope").textContent=monthly ? display(cat)+" · October 2019 to April 2020" :
      "Storewide ranking across seven months. The totals above apply to "+display(cat).toLowerCase()+".";
    host.replaceChildren();
    const rows=monthly ? months.map(({month})=>({label:monthLabel(month),...salesRow(cat,month)})) :
      categories.map(c=>({label:display(c),...salesRow(c,"All")})).sort((a,b)=>b.sales-a.sales);
    const max=Math.max(1,...rows.map(r=>r.sales));
    if(monthly){
      drawMonthly(host,rows,max,activeMonth,r=>r.sales,
        r=>r.label+" · "+money(r.sales)+" recorded price units · "+count(r.orders)+" purchasing sessions",
        "Month of purchase","Total purchase value (recorded price units)",i=>{activeMonth=i;renderSales()});
      const r=activeMonth===null ? rows.find(r=>r.sales===max) : rows[activeMonth];
      const mostSessions=rows.reduce((a,b)=>a.orders>=b.orders ? a : b);
      const note=(activeMonth===null?"Highest recorded purchase value · ":"")+r.label+" · "+money(r.sales)+" price units · "+count(r.orders)+" purchasing sessions.";
      byId("sales-note").textContent=activeMonth===null && r!==mostSessions
        ? note+" Purchasing sessions peaked in "+mostSessions.label+" ("+count(mostSessions.orders)+")."
        : note;
    } else {
      const headings=el("div","sales-ranking-headings");
      headings.append(el("span","","Department"),el("span","","Total purchase value (recorded price units)"));
      host.append(headings);
      for(const r of rows){
        const b=bar(r.label,short(r.sales),r.sales/max,r.label+" · "+money(r.sales)+" recorded price units");
        b.setAttribute("aria-pressed",String(r.cat===cat));
        b.onclick=()=>{byId("sales-cat").value=r.cat;renderSales();host.querySelector('[aria-pressed=true]').focus({preventScroll:true})};
        host.append(b);
      }
      const rank=rows.findIndex(row=>row.cat===cat);
      const shown=rows[Math.max(rank,0)];
      const missing=salesRow("Unknown","All");
      const share=percent(shown.sales,salesRow("All","All").sales);
      byId("sales-note").textContent=shown.label+" · Rank "+(Math.max(rank,0)+1)+" of "+rows.length+
        " groups · "+share+" of storewide purchase value."+
        (rank===-1 ? " Another "+short(missing.sales)+" price units have no department label." : "");
    }
    const table=el("table"),heading=table.insertRow();
    [monthly?"Month":"Category","Recorded purchase value","Purchasing sessions"].forEach(s=>heading.append(el("th","",s)));
    for(const r of rows){const tr=table.insertRow();[r.label,money(r.sales),count(r.orders)].forEach(t=>tr.insertCell().textContent=t)}
    byId("funnel-table").replaceChildren(table);
  }
  function bar(label,value,fraction,title){
    const b=el("button","storebar");b.type="button";b.title=title;
    const rail=el("span","store-rail"),fill=el("i");fill.style.width=100*fraction+"%";rail.append(fill);
    b.append(el("span","",label),rail,el("strong","",value));return b;
  }

  function renderShoppingSankey(views, carts, before, after, purchased, direct) {
    const host = byId("sf-sankey-chart");
    const body = byId("sf-sankey-paths");
    host.replaceChildren();
    body.replaceChildren();
    const showViewOnly = !byId("sf-hide-view-only").checked;
    const buyers = purchased + direct;
    const shownBefore = showViewOnly ? before : 0;
    const shownViews = views - (before - shownBefore);
    byId("sf-sankey-scope").textContent = showViewOnly
      ? count(before)+" shoppers ("+percent(before,views)+") neither carted nor bought. Hide this path to see the smaller flows more clearly."
      : count(shownViews)+" shoppers shown. Band widths rescale to the visible flows. Table shares still use all "+count(views)+" first viewers.";
    const scale = n => shownViews ? 174*n/shownViews : 0;
    const viewY = showViewOnly ? 112 : 94;
    const dropY = 57;
    const cartY = showViewOnly ? Math.max(232,dropY+scale(before)+60) : viewY;
    const purchaseY = Math.max(showViewOnly ? 278 : 122,dropY+scale(shownBefore+after)+34);
    const directY = cartY+scale(carts)+14;
    const viewX = 25, cartX = 350, resultX = 674, nodeWidth = 12;
    const height = Math.max(showViewOnly ? 339 : 235,directY+scale(direct)+20,purchaseY+scale(buyers)+20);
    const chart = svgNode("svg",{viewBox:"0 0 890 "+height,role:"img",
      "aria-label":showViewOnly
        ? "Flows from first views to carts, purchases and no purchase within seven days. Exact counts follow in the table."
        : "Paths taken by shoppers who carted or purchased within seven days. Exact counts follow in the table."});
    host.append(chart);
    function svgText(x,y,label,cls) {
      const text = svgNode("text",{x,y,class:cls});
      text.textContent = label;
      chart.append(text);
    }
    const flows = [
      {label:"Viewed, never carted, no purchase", count:before, viewOnly:true, color:"#c8774d", x1:viewX,x2:resultX,y1:viewY,y2:dropY, via:dropY},
      {label:"Viewed, then carted", count:carts, color:"#709be2", x1:viewX,x2:cartX,y1:viewY+scale(shownBefore),y2:cartY},
      {label:"Carted, no purchase", stageShare:percent(after,carts)+" of shoppers who carted", count:after, color:"#ac4826", x1:cartX,x2:resultX,y1:cartY,y2:dropY+scale(shownBefore)},
      {label:"Purchased after carting", stageShare:percent(purchased,carts)+" of shoppers who carted", count:purchased, color:"#2453a6", x1:cartX,x2:resultX,y1:cartY+scale(after),y2:purchaseY},
      {label:"Purchased without a preceding cart", stageShare:percent(direct,buyers)+" of purchasers", count:direct, color:"#7352a2", x1:viewX,x2:resultX,y1:viewY+scale(shownBefore+carts),y2:purchaseY+scale(purchased), via:directY}
    ];
    for (const f of flows) {
      if (f.viewOnly && !showViewOnly) continue;
      if (f.count) {
        const from = f.x1+nodeWidth;
        const width = scale(f.count);
        function curve(x1,y1,x2,y2) {
          const mid = (x1+x2)/2;
          return "C"+mid+" "+y1+" "+mid+" "+y2+" "+x2+" "+y2;
        }
        function edge(offset,reverse) {
          const points = [[from,f.y1+offset]];
          if (f.via !== undefined) points.push([cartX,f.via+offset]);
          points.push([f.x2,f.y2+offset]);
          if (reverse) points.reverse();
          return points.slice(1).map((point,i)=>curve(...points[i],...point)).join("");
        }
        const ribbon = svgNode("path",{fill:f.color,class:"sf-ribbon",d:
          "M"+from+" "+f.y1+edge(0,false)+"v"+width+edge(width,true)+"Z"});
        const tip = svgNode("title",{});
        tip.textContent = f.label+" · "+count(f.count)+" shoppers · "+percent(f.count,views)+" of first viewers"+(f.stageShare ? " · "+f.stageShare : "");
        ribbon.append(tip);
        chart.append(ribbon);
      }
      const row = body.insertRow();
      const label = el("th");
      label.scope = "row";
      const swatch = el("i","sf-path-swatch");
      swatch.style.background = f.color;
      swatch.setAttribute("aria-hidden","true");
      label.append(swatch,f.label);
      if (f.stageShare) label.append(el("small","sf-stage-share",f.stageShare));
      row.append(label);
      row.insertCell().textContent = count(f.count);
      row.insertCell().textContent = percent(f.count,views);
    }
    const nodes = [
      [showViewOnly ? "First viewers" : "Viewers shown",shownViews,viewX,viewY,"#234274"],
      ["Cart",carts,cartX,cartY,"#365f9f"],
      ["Purchase",buyers,resultX,purchaseY,"#214686"]
    ];
    nodes.push([showViewOnly ? "No purchase in 7 days" : "No purchase after cart",shownBefore+after,resultX,dropY,"#a7502d",!showViewOnly]);
    for (const [label,n,x,y,color,isCartDrop = false] of nodes) {
      chart.append(svgNode("rect",{x,y,width:nodeWidth,height:scale(n),fill:color,rx:1}));
      const onRight = x === resultX;
      const labelX = onRight ? x+nodeWidth+8 : x;
      const denominator = isCartDrop ? carts : views;
      svgText(labelX,y-34,label,"sf-sankey-label");
      svgText(labelX,y-18,count(n)+" · "+percent(n,denominator),"sf-sankey-count");
      svgText(labelX,y-4,isCartDrop ? "of shoppers who carted" : "of all first viewers","sf-sankey-count");
    }
  }

  function renderShoppingFunnel() {
    const {root} = window.journeyTree(data.journey, byId("overview-category").value);
    const [sameCart, otherCart, noCart] = root.children;
    const carts = sameCart.count + otherCart.count;
    const cartLost = sameCart.outcomes.noPurchase + otherCart.outcomes.noPurchase;
    const purchases = carts - cartLost;
    const direct = noCart.count - noCart.outcomes.noPurchase;
    const lost = root.outcomes.noPurchase;
    const metrics = {
      "sf-views":count(root.count),
      "sf-view-rate":percent(root.count,root.count)+" of first viewers",
      "sf-cart":count(carts),
      "sf-cart-rate":percent(carts, root.count)+" of first viewers",
      "sf-purchase":count(purchases),
      "sf-purchase-view-rate":percent(purchases,root.count)+" of first viewers",
      "sf-purchase-rate":percent(purchases, carts)+" of shoppers who carted went on to buy.",
      "sf-lost":count(lost),
      "sf-lost-rate":percent(lost,root.count)+" of first viewers",
      "sf-view-drop":count(noCart.outcomes.noPurchase),
      "sf-after-cart-drop":count(cartLost),
      "sf-bypass":count(direct)+" shoppers · "+percent(direct,root.count)+" of first viewers"
    };
    for (const [id,value] of Object.entries(metrics)) byId(id).textContent = value;
    renderShoppingSankey(root.count,carts,noCart.outcomes.noPurchase,cartLost,purchases,direct);
    const stages = [["sf-view-fill",root.count],["sf-cart-fill",carts],["sf-purchase-fill",purchases]];
    const widths = stages.map(([id,value]) => {
      const width = root.count ? 100*value/root.count : 0;
      byId(id).setAttribute("x",50-width/2);
      byId(id).setAttribute("width",width);
      return width;
    });
    for (const [i,id] of ["sf-taper-to-cart","sf-taper-to-purchase"].entries()) {
      const top = 46+i*72, bottom = top+52;
      const start = widths[i]/2, end = widths[i+1]/2;
      byId(id).setAttribute("d",`M${50-start},${top} H${50+start} L${50+end},${bottom} H${50-end} Z`);
    }
  }

  const firstViewCategories = [...new Set(data.journey.rows.map(row=>row.category))].sort();
  options("overview-category",["", ...firstViewCategories],category=>category ? display(category) : "All categories","");
  for (const view of ["funnel","sankey"]) {
    byId("sf-view-"+view).onclick = () => {
      for (const panel of ["funnel","sankey"]) {
        byId("sf-"+panel+"-panel").hidden = panel !== view;
        byId("sf-view-"+panel).setAttribute("aria-pressed",String(panel === view));
      }
    };
  }
  byId("overview-category").onchange=renderShoppingFunnel;
  byId("sf-hide-view-only").onchange=renderShoppingFunnel;
  byId("sales-cat").onchange=()=>{activeMonth=null;renderSales()};
  byId("monthly-sales").onclick=()=>{salesMode="monthly";renderSales()};
  byId("compare-sales").onclick=()=>{salesMode="compare";renderSales()};
  options("sales-cat",["All",...categories],display,"All");
  document.querySelectorAll("button:disabled, select:disabled, #sf-hide-view-only:disabled").forEach(e=>e.disabled=false);
  renderSales();
  initVisits();
  renderShoppingFunnel();
  window.renderDepartmentPrices(data.departmentPrices);
  document.documentElement.dataset.ready="true";
  if (!window.prerenderCharts) window.enhanceVizControls?.();
})();
