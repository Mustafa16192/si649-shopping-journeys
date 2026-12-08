"use strict";
(() => {
  const data = JSON.parse(document.getElementById("article-data").textContent);
  const byId = id => document.getElementById(id);
  const count = n => n.toLocaleString("en-US");
  const percent = (n,d) => d ? (100*n/d).toFixed(1)+"%" : "—";
  const display = c => c==="All" ? "Whole store" : c==="Unknown" ? "Missing department" : c[0].toUpperCase()+c.slice(1).replaceAll("_"," ");
  const months = data.funnel.filter(r=>r.month!=="All").sort((a,b)=>a.month.localeCompare(b.month));
  const monthLabel = m => m==="All" ? "All seven months" : new Date(m+"-02T12:00:00Z").toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
  const categories = [...new Set(data.paths.map(r=>r.cat))].filter(c=>c!=="All").sort();
  const labels = {same:"Viewed the carted item",other:"Viewed another item",cart:"Added to cart again",buy:"Purchased an item",none:"No later event",tie:"Tied actions"};
  const index = new Map(data.paths.map(r=>[[r.cat,r.month,r.path].join("|"),r]));
  const row = (c,m,p) => index.get([c,m,p].join("|")) || {n:0,buy:0,same:0};
  const el = (tag,cls,txt) => {const e=document.createElement(tag); if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
  function options(id,items,label,value) {
    const s=byId(id);s.replaceChildren(...items.map(k=>new Option(label(k),k)));s.value=value;
  }
  function svgNode(tag,attrs) {
    const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
    Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n;
  }
  function funnel(){
    const selected=byId("view-month").value, host=byId("lines");host.replaceChildren();
    for(const [field,base,title] of [["cart","n","First viewers who reached a cart"],["buy","cart","Cart shoppers who went on to buy"]]){
      host.append(el("strong","",title));
      const plot=el("div","trend-plot funnel-plot");
      for(const rate of [0,20,40,60]){
        const grid=el("div","trend-grid");grid.style.bottom=rate/60*100+"%";grid.append(el("span","",rate+"%"));plot.append(grid);
      }
      const svg=svgNode("svg",{viewBox:"0 0 100 100",preserveAspectRatio:"none","aria-hidden":true});
      const points=months.map((r,i)=>[i*100/(months.length-1),100*r[field]/r[base]]);
      svg.append(svgNode("polyline",{points:points.map(([x,v])=>x+","+(100-v/60*100)).join(" "),fill:"none",stroke:field==="buy"?"#994627":"#146458","stroke-width":3,"vector-effect":"non-scaling-stroke"}));plot.append(svg);
      months.forEach((r,i)=>{
        const [x,v]=points[i], b=el("button","trend-point "+(field==="buy"?"series-1":""));
        b.style.left=x+"%";b.style.bottom=v/60*100+"%";b.title=monthLabel(r.month)+" · "+title+" · "+v.toFixed(1)+"%";b.setAttribute("aria-label",b.title);b.setAttribute("aria-pressed",String(selected===r.month));
        b.onclick=()=>{byId("view-month").value=r.month;funnel();byId("view-month").focus()};plot.append(b);
        const tick=el("span","trend-month",monthLabel(r.month).slice(0,3));tick.style.left=x+"%";plot.append(tick);
      });host.append(plot);
    }
    const r=months.find(x=>x.month===selected);byId("funnel-note").textContent=monthLabel(selected)+": for every 1,000 first viewers, about "+Math.round(1000*r.cart/r.n)+" reached a cart and "+Math.round(1000*r.buy/r.n)+" went on to buy.";
    const table=el("table");const tr=table.insertRow();["First view","Viewers","Reached cart","Then bought"].forEach(t=>tr.append(el("th","",t)));
    months.forEach(r=>{const tr=table.insertRow();[monthLabel(r.month),count(r.n),count(r.cart),count(r.buy)].forEach(t=>tr.insertCell().textContent=t)});byId("funnel-table").replaceChildren(table);
  }
  function bar(label,value,fraction,title){
    const b=el("button","storebar");b.type="button";b.title=title;
    const rail=el("span","store-rail"),fill=el("i");fill.style.width=100*fraction+"%";rail.append(fill);
    b.append(el("span","",label),rail,el("strong","",value));return b;
  }
  function drawPurchaseFlow(r) {
    const host = byId("purchase-flow");
    host.replaceChildren();
    if (!r.n) return;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 760 355");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Seven-day purchase outcomes. Ribbon thickness represents shopper count.");
    function add(tag, attrs, value) {
      const el = document.createElementNS(svg.namespaceURI, tag);
      for (const [name, v] of Object.entries(attrs)) el.setAttribute(name, v);
      if (value !== undefined) el.textContent = value;
      svg.append(el);
      return el;
    }
    const scale = 142 / r.n;
    const no = r.n - r.buyers;
    const other = r.buyers - r.same_buyers;
    const purchaseTop = 120 + no * scale;
    const sameTop = purchaseTop - 8;
    const otherTop = sameTop + r.same_buyers * scale + 66;
    function ribbon(x1, y1, x2, y2, n, fill) {
      if (!n) return;
      const mid = (x1 + x2) / 2;
      const h = n * scale;
      add("path", {d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}
        v${h} C${mid},${y2+h} ${mid},${y1+h} ${x1},${y1+h} Z`, fill, "data-count": n});
    }
    ribbon(13, 102, 340, 46, no, "#ced5cd");
    ribbon(13, 102 + no * scale, 340, purchaseTop, r.buyers, "#92c9bc");
    ribbon(349, purchaseTop, 746, sameTop, r.same_buyers, "#82bfb1");
    ribbon(349, purchaseTop + r.same_buyers * scale, 746, otherTop, other, "#e3b58e");
    function station(x, y, n, label, detail, color, anchor) {
      add("rect", {x, y, width: 9, height: n * scale, fill: color});
      const tx = anchor === "end" ? x + 9 : x;
      add("text", {x: tx, y: y - 26, "text-anchor": anchor, class: "flow-label"}, label);
      add("text", {x: tx, y: y - 8, "text-anchor": anchor, class: "flow-value"}, detail);
    }
    station(4, 102, r.n, "Selected shoppers", count(r.n), "#375c52", "start");
    station(340, 46, no, "No recorded purchase", count(no) + " · " + percent(no, r.n), "#78877d", "middle");
    station(340, purchaseTop, r.buyers, "Made a purchase", count(r.buyers) + " · " + percent(r.buyers, r.n), "#206f61", "middle");
    if (r.buyers) {
      station(746, sameTop, r.same_buyers, "Bought the carted item", count(r.same_buyers) + " · " + percent(r.same_buyers, r.buyers) + " of buyers", "#206f61", "end");
      station(746, otherTop, other, "Bought only other items", count(other) + " · " + percent(other, r.buyers) + " of buyers", "#995c30", "end");
    }
    host.append(svg);
  }

  let cat="All",month="All",path="same";
  function render(){
    for(const id of ["department","out-dept"])byId(id).value=cat;
    for(const id of ["cart-month","out-month"])byId(id).value=month;
    byId("branch").value=path;
    const byCount=byId("rank").value==="count";
    const ranks=categories.map(c=>{
      const n=row(c,month,"All").n, same=row(c,month,"same").n;
      const runner=Object.keys(labels).filter(k=>k!=="same").sort((a,b)=>row(c,month,b).n-row(c,month,a).n)[0];
      return {c,n,same,runner,value:byCount?same:(n?same/n:0)};
    }).sort((a,b)=>(a.c==="Unknown")-(b.c==="Unknown")||b.value-a.value);
    const max=byCount?Math.max(1,...ranks.map(r=>Math.max(r.same,row(r.c,month,r.runner).n))):1;
    const host=byId("ranks");host.replaceChildren();
    for(const r of ranks){
      const runner=row(r.c,month,r.runner).n;
      const detail=display(r.c)+": "+count(r.same)+" of "+count(r.n)+" first carts. Next-most-common: "+labels[r.runner]+" ("+count(runner)+").";
      const b=bar(display(r.c),byCount?count(r.same):percent(r.same,r.n),r.value/max,detail);
      const marker=el("i","runner");marker.style.left=100*(byCount?runner:(r.n?runner/r.n:0))/max+"%";b.children[1].append(marker);
      b.setAttribute("aria-label",detail+" Explore this department.");b.setAttribute("aria-pressed",String(r.c===cat));
      b.onclick=()=>{cat=r.c;render();byId("department").focus()};host.append(b);
    }
    const selectedRank=ranks.find(r=>r.c===cat);
    byId("rank-note").textContent=selectedRank ?
      display(cat)+": "+count(selectedRank.same)+" of "+count(selectedRank.n)+" first-cart shoppers viewed the carted item next. The runner-up was “"+labels[selectedRank.runner]+"” ("+count(row(cat,month,selectedRank.runner).n)+")." :
      "Whole store · "+monthLabel(month)+" · "+count(row(cat,month,"same").n)+" of "+count(row(cat,month,"All").n)+" first-cart shoppers viewed the carted item next.";
    const scope=display(cat)+" · "+monthLabel(month),metric=byId("metric").value;
    byId("compare-scope").textContent=scope+". Each bar starts with 100 shoppers on that path. Select a bar to follow them into Figure 4.";
    const compare=byId("comparison");compare.replaceChildren();
    for(const k of ["same","other"]){
      const r=row(cat,month,k);
      const b=bar(labels[k],percent(r[metric],r.n),r.n?r[metric]/r.n:0,count(r[metric])+" of "+count(r.n)+" shoppers");
      b.setAttribute("aria-pressed",String(k===path));b.onclick=()=>{path=k;render();byId("outcome-figure").scrollIntoView();byId("branch").focus({preventScroll:true})};compare.append(b);
    }
    const a=row(cat,month,"same"),b=row(cat,month,"other");
    byId("compare-note").textContent="Within seven days, "+percent(a[metric],a.n)+" of the same-item group and "+percent(b[metric],b.n)+" of the different-item group "+(metric==="buy"?"bought something.":"bought the originally carted product.");
    const r=row(cat,month,path);
    byId("flow-scope").textContent=scope+" · "+(labels[path]||"All first carts")+". "+count(r.n)+" shoppers.";
    drawPurchaseFlow({n:r.n,buyers:r.buy,same_buyers:r.same});
    const list=el("ul");
    for(const [label,n] of [["No recorded purchase",r.n-r.buy],["Bought anything",r.buy],["Bought the carted item",r.same],["Bought only other products",r.buy-r.same]]){
      list.append(el("li","",label+" · "+count(n)+" shoppers"));
    }
    byId("outcome-counts").replaceChildren(list);
    byId("end-note").textContent=r.buy?count(r.buy-r.same)+" of "+count(r.buy)+" buyers ("+percent(r.buy-r.same,r.buy)+") bought only other products. That is "+percent(r.buy-r.same,r.n)+" of the starting group.":"No purchase was recorded for this group in the seven-day window.";
  }
  const keys=months.map(r=>r.month);
  options("view-month",keys,monthLabel,"2019-11");
  for(const id of ["cart-month","out-month"])options(id,["All",...keys],monthLabel,"All");
  for(const id of ["department","out-dept"])options(id,["All",...categories],display,"All");
  options("branch",["All",...Object.keys(labels)],k=>labels[k]||"All qualifying carts","same");
  document.querySelectorAll("button:disabled,select:disabled").forEach(e=>e.disabled=false);
  byId("view-month").onchange=funnel;
  for(const id of ["cart-month","out-month"])byId(id).onchange=e=>{month=e.target.value;render()};
  for(const id of ["department","out-dept"])byId(id).onchange=e=>{cat=e.target.value;render()};
  byId("branch").onchange=e=>{path=e.target.value;render()};
  byId("rank").onchange=byId("metric").onchange=render;
  funnel();render();document.documentElement.dataset.ready="true";
})();
