"use strict";

(() => {
  const data = JSON.parse(document.getElementById("article-data").textContent);
  const departments = ["furniture", "electronics"];
  const categories = data.funnel.map(r => r.category);
  const seriesClass = cat => departments.indexOf(cat) === 0 ? "series-primary" : "series-comparison";
  const pathNames = new Map([
    ["Viewed carted item", "Viewed the carted item"],
    ["Purchase", "Purchased an item"],
    ["Viewed another item", "Viewed another item"],
    ["Cart again", "Added to cart again"],
    ["No later event", "No later event"],
    ["Tied actions", "Tied actions"]
  ]);
  const months = [...new Set(data.rows.map(row => row.period))].filter(p => p !== "All").sort();
  const index = new Map(data.rows.map(r => [[r.category, r.period, r.path].join("|"), r]));
  const empty = { n: 0, buyers: 0, same_buyers: 0, median_next: null };
  const row = (department, period, path) => index.get([department, period, path].join("|")) || empty;
  const byId = id => document.getElementById(id);
  const count = n => n.toLocaleString("en-US");
  const percent = (n, total) => total ? (100 * n / total).toFixed(1) + "%" : "n/a";
  const capital = s => s === "Unknown" ? "Missing category" : (s.charAt(0).toUpperCase() + s.slice(1)).replaceAll("_", " ");
  const formatMonth = new Intl.DateTimeFormat("en-US", {month: "short", year: "numeric", timeZone: "UTC"});
  const monthName = p => p === "All" ? "All seven months" : formatMonth.format(new Date(p + "-01T00:00:00Z"));
  let currentPath = "Viewed carted item";

  function node(tag, className, content) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (content !== undefined) el.textContent = content;
    return el;
  }
  // A shared link can open directly on a valid pair of departments.
  const query = new URLSearchParams(location.search);
  const focus = query.get("department");
  const peer = query.get("compare");
  if (categories.includes(focus) && categories.includes(peer) && focus !== peer) {
    departments.splice(0, 2, focus, peer);
  }
  function axis(labels, className) {
    const el = node("div", "axis " + className);
    el.setAttribute("aria-hidden", "true");
    for (const label of labels) el.append(node("span", "", label));
    return el;
  }
  function table(headings, caption) {
    const el = node("table");
    el.createCaption().textContent = caption;
    const head = el.createTHead().insertRow();
    for (const heading of headings) {
      const th = node("th", "", heading);
      th.scope = "col";
      head.append(th);
    }
    el.createTBody();
    return el;
  }
  function newTableRow(tableElement, label) {
    const tr = tableElement.tBodies[0].insertRow();
    const th = node("th", "", label);
    th.scope = "row";
    tr.append(th);
    return tr;
  }

  function drawFunnel() {
    const host = byId("intro-chart");
    host.replaceChildren();
    const r = data.funnel.find(record => record.category === departments[0]);
    const medianSeconds = Math.round(r.median_purchase_seconds);
    byId("timing-summary").textContent = "Among " + count(r.bought) + " shoppers who finished, median time to purchase was " +
      Math.floor(medianSeconds / 60) + "m " + medianSeconds % 60 + "s. Mean time was " + r.mean_purchase.toFixed(2) + " hours.";
    byId("intro-scope").textContent = capital(r.category) + " · All seven months. Follow 1,000 first-view shoppers for seven days.";
    for (const [field, label] of [["viewers", "First view"], ["carted", "Reached cart"], ["bought", "Then purchased"]]) {
      const stage = node("div", "stage");
      const value = 1000 * r[field] / r.viewers;
      const line = node("div", "reach-line");
      const bar = node("div", "reach-bar series-primary");
      bar.style.width = value / 10 + "%";
      bar.append(node("span", "bar-label", count(Math.round(value))));
      line.append(bar);
      stage.append(node("span", "stage-name", label), line);
      host.append(stage);
    }
    host.append(axis(["0", "250", "500", "750", "1,000"], "reach-axis"));
    byId("intro-note").textContent = "Each stage includes shoppers who reached every earlier stage. The cart and purchase can involve different products in this department.";
  }
  function funnelTable() {
    const el = table(["Department", "First viewers", "Reached cart", "Then purchased", "Mean to cart", "Mean to purchase", "Median to purchase"],
      "Seven-day stage counts and elapsed times among completed journeys");
    const cat = departments[0];
    const r = data.funnel.find(record => record.category === cat);
    const tr = newTableRow(el, capital(cat));
    const seconds = Math.round(r.median_purchase_seconds);
    [count(r.viewers), count(r.carted), count(r.bought), r.mean_cart.toFixed(2) + " h", r.mean_purchase.toFixed(2) + " h",
      Math.floor(seconds / 60) + "m " + seconds % 60 + "s"].forEach(value => { tr.insertCell().textContent = value; });
    byId("funnel-table").replaceChildren(el);
  }

  function drawTrend(period) {
    const path = currentPath;
    const host = byId("trend-lines");
    host.replaceChildren();
    byId("trend-action").value = path;
    const questions = {
      "Viewed carted item": "How often did shoppers view the carted item next?",
      "Viewed another item": "How often did shoppers look at a different item next?",
      "Purchase": "How often was a purchase the next action?",
      "Cart again": "How often did shoppers add something to their cart again?",
      "Tied actions": "How often did different next actions share a timestamp?",
      "No later event": "How often was there no later event within seven days?",
      "All": "Which shoppers are we following?"
    };
    byId("trend-title").textContent = questions[path];
    const definition = {
      "Cart again": "The next cart addition could involve the original product or a different one.",
      "Tied actions": "Several kinds of action shared the earliest later timestamp, so their order is unknown."
    };
    byId("trend-scope").textContent = "Share of each department’s first carts, October 2019 through April 2020. " + (definition[path] || "");
    const follow = byId("trend-follow");
    follow.textContent = "Follow " + count(row(departments[0], period, path).n) + " " +
      capital(departments[0]) + " shoppers into Figure 4 ↓";
    const finding = byId("trend-finding");
    if (path === "All") {
      finding.textContent = "All qualifying carts are selected. Choose a next action to see how often it occurred.";
      return;
    }
    const series = departments.map(cat => months.map(m => {
      const total = row(cat, m, "All").n;
      return total ? 100 * row(cat, m, path).n / total : null;
    }));
    const gaps = months.map((m,i) => series.every(v => v[i] !== null) ? Math.abs(series[0][i]-series[1][i]) : null);
    const valid = gaps.filter(v => v !== null);
    if (valid.length) {
      const high = gaps.indexOf(Math.max(...valid)), low = gaps.indexOf(Math.min(...valid));
      const gapText = i => gaps[i].toFixed(1) + (gaps[i].toFixed(1) === "1.0" ? " point" : " points");
      finding.textContent = high === low ? "The department gap was " + gapText(high) + " in every comparable month." :
        "The gap was widest in " + monthName(months[high]) + " (" + gapText(high) + ") and narrowest in " +
        monthName(months[low]) + " (" + gapText(low) + ").";
    } else finding.textContent = "No month has qualifying carts in both departments.";
    const key = node("div","trend-key");
    departments.forEach((cat,j) => key.append(node("span","trend-series series-"+j,capital(cat))));
    host.append(key);
    const plot = node("div","trend-plot");
    const observed = series.flat().filter(v => v !== null);
    const step = [1,2,5,10,20,25].find(v => 4*v >= Math.max(0,...observed));
    const ceiling = step * 4;
    for (let i=0;i<=4;i++) {
      const grid = node("div","trend-grid");
      grid.style.bottom = i*25+"%";
      grid.append(node("span","",step*i+"%"));
      plot.append(grid);
    }
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 100 100");
    svg.setAttribute("preserveAspectRatio","none");
    svg.setAttribute("aria-hidden","true");
    series.forEach((values,j) => {
      const line = document.createElementNS(ns,"path");
      let d = "";
      values.forEach((v,i) => {
        if (v === null) return;
        d += (i && values[i-1] !== null ? "L" : "M") + (100*i/(months.length-1)) + " " + (100-100*v/ceiling)+" ";
      });
      line.setAttribute("d",d);
      line.setAttribute("class","trend-stroke series-"+j);
      line.setAttribute("vector-effect","non-scaling-stroke");
      svg.append(line);
    });
    plot.append(svg);
    months.forEach((m,i) => {
      const x = 100*i/(months.length-1)+"%";
      const tick = node("span","trend-month",monthName(m).split(" ")[0]);
      tick.style.left = x;
      plot.append(tick);
      series.forEach((v,j) => {
        if (v[i] === null) return;
        const point = node("button","trend-point series-"+j);
        point.style.left = x;
        point.style.bottom = 100*v[i]/ceiling+"%";
        point.title = capital(departments[j])+" · "+monthName(m)+" · "+v[i].toFixed(1)+"%";
        point.setAttribute("aria-label",point.title+". Follow this group in Figure 4.");
        point.onclick = () => {
          if (j) chooseDepartment(0, departments[j]);
          choosePeriod(m);
          follow.focus();
        };
        plot.append(point);
      });
    });
    host.append(plot);
  }

  function drawMonthly(period) {
    const host = byId("month-chart");
    host.replaceChildren();
    if (currentPath === "All") {
      host.append(node("p", "fine", "Choose a next-action branch above to compare its monthly share."));
      return;
    }
    const header = node("div", "month-head");
    ["Entry", "Share of carts (0–100%)", ...departments.map(capital)].forEach(name => header.append(node("span", "", name)));
    host.append(header);
    for (const m of months) {
      const button = node("button", "month-row");
      button.dataset.month = m;
      button.setAttribute("aria-pressed", String(m === period));
      const track = node("span", "month-track");
      track.setAttribute("aria-hidden", "true");
      const values = departments.map(cat => {
        const total = row(cat, m, "All").n;
        return total ? 100 * row(cat, m, currentPath).n / total : null;
      });
      const shown = values.map(v => v === null ? "n/a" : v.toFixed(1) + "%");
      const connector = node("i", "month-line");
      connector.style.left = Math.min(...values) + "%";
      connector.style.width = Math.abs(values[0] - values[1]) + "%";
      if (values.every(v => v !== null)) track.append(connector);
      for (const [i, cat] of departments.entries()) {
        if (values[i] === null) continue;
        const point = node("i", "month-point " + seriesClass(cat));
        point.style.left = values[i] + "%";
        track.append(point);
      }
      button.append(node("span", "", monthName(m)), track);
      departments.forEach((cat, i) => {
        const cell = node("span", "", shown[i]);
        cell.append(node("small", "", count(row(cat, m, "All").n) + " carts"));
        button.append(cell);
      });
      button.append(node("small", "coverage-note", "Storewide category label coverage: " +
        (100 * data.categoryLabelCoverage[m]).toFixed(1) + "%"));
      button.setAttribute("aria-label", monthName(m) + ". " + departments.map((cat, i) => capital(cat) + " " +
        shown[i] + " of " + count(row(cat, m, "All").n) + " carts").join(", ") + ". " + button.lastChild.textContent + ". Select month.");
      button.onclick = () => {
        choosePeriod(m);
        host.querySelector('[data-month="' + m + '"]').focus({preventScroll: true});
      };
      host.append(button);
    }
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

  function drawOutcomes(period) {
    const cat = departments[0];
    const r = row(cat, period, currentPath);
    byId("outcome-action").value = currentPath;
    byId("outcome-month").value = period;
    byId("outcome-scope").textContent = capital(cat) + " · " + monthName(period) + ". " +
      (r.n ? "Each shopper follows one branch according to purchases within seven days of the first cart." :
        "No qualifying shoppers took this path during this period.");
    drawPurchaseFlow(r);
    const source = byId("trace-source");
    source.replaceChildren(node("strong", "", count(r.n) + " shoppers"),
      node("span", "", currentPath === "All" ? "All qualifying first carts" : "Next action: " + pathNames.get(currentPath)));
    const host = byId("counts");
    host.replaceChildren();
    function branch(label, value, base, unit) {
      const item = node("li", "tree-node");
      item.append(node("span", "tree-label", label), node("strong", "", count(value)),
        node("small", "", base ? percent(value, base) + " of " + unit : "Share undefined · no " + unit));
      item.dataset.count = value;
      return item;
    }
    const first = node("ul", "first-split");
    const purchased = branch("Made a purchase", r.buyers, r.n, "selected shoppers");
    const second = node("ul", "buyer-split");
    second.append(branch("Bought the carted item", r.same_buyers, r.buyers, "buyers"),
      branch("Bought only other items", r.buyers - r.same_buyers, r.buyers, "buyers"));
    purchased.append(second);
    first.append(branch("No recorded purchase", r.n - r.buyers, r.n, "selected shoppers"), purchased);
    host.append(first);
    byId("buyer-insight").textContent = r.buyers ? percent(r.buyers - r.same_buyers, r.buyers) +
      " of buyers in this group bought only other items. Counting every purchase as a sale of the carted item would include these shoppers." :
      "There were no buyers in this group, so a buyers-only percentage is undefined.";

  }

  function drawLinked() {
    const period = byId("entry").value;
    const totals = departments.map(cat => row(cat, period, "All").n);
    const names = departments.map(capital);
    const key = byId("action-key");
    key.replaceChildren();
    departments.forEach((cat, i) => {
      const label = node("span", "cohort");
      label.append(node("i", seriesClass(cat)), node("b", "", names[i]), node("span", "", count(totals[i]) + " first carts"));
      key.append(label);
    });
    byId("col-focus").textContent = names[0];
    byId("col-peer").textContent = names[1];
    byId("origin").setAttribute("aria-pressed", String(currentPath === "All"));
    let selectedDifference = null;
    Array.from(pathNames.entries()).forEach(([path, label], i) => {
      const branches = departments.map(cat => row(cat, period, path));
      const rates = branches.map((r, j) => totals[j] ? 100 * r.n / totals[j] : null);
      const shares = branches.map((r, j) => percent(r.n, totals[j]));
      const track = node("span", "action-track");
      track.setAttribute("aria-hidden", "true");
      if (rates.every(v => v !== null)) {
        const difference = rates[0] - rates[1];
        if (path === currentPath) selectedDifference = difference;
        const bridge = node("i", "action-bridge");
        bridge.style.left = Math.min(...rates) + "%";
        bridge.style.width = Math.abs(difference) + "%";
        track.append(bridge);
      }
      rates.forEach((v, j) => {
        if (v === null) return;
        const point = node("i", "action-point " + seriesClass(departments[j]));
        point.style.left = v + "%";
        track.append(point);
      });
      const button = byId("action-" + i);
      button.replaceChildren(node("span", "action-name", label), track,
        ...shares.map((share, j) => node("strong", "share-" + j, share)));
      button.setAttribute("aria-pressed", String(path === currentPath));
      button.setAttribute("aria-label", label + ". " + names[0] + " " + shares[0] + ", " + names[1] + " " + shares[1] + ". Follow the " + names[0] + " group into Figure 4.");
    });
    const note = byId("selected-gap");
    note.hidden = selectedDifference === null;
    if (!note.hidden) {
      const magnitude = Math.abs(selectedDifference);
      const gap = magnitude < 0.05 ? "under 0.1" : magnitude.toFixed(1);
      note.textContent = pathNames.get(currentPath) + " · " + (magnitude === 0 ? "The shares were equal." :
        gap + " percentage points more common in " + names[selectedDifference > 0 ? 0 : 1] + ".");
    }
    let text = "Figure 4 now follows all qualifying first carts in " + names[0] + ".";
    if (currentPath !== "All") {
      const samples = departments.map((cat, j) => {
        const branch = row(cat, period, currentPath);
        return names[j] + ": " + count(branch.n) + " of " + count(totals[j]) + " (" + percent(branch.n, totals[j]) + ")";
      });
      text = "Selected: " + pathNames.get(currentPath) + ". " + samples.join(". ") + ".";
      if (currentPath === "Viewed carted item") {
        const times = departments.map(cat => row(cat, period, currentPath).median_next);
        const observed = times.flatMap((t, j) => t === null ? [] : [Math.round(3600 * t) + " seconds in " + names[j]]);
        if (observed.length) text += " Median time to that view was " + observed.join(" and ") + ".";
      }
    }
    byId("branch-readout").textContent = text;
    drawTrend(period);
    drawMonthly(period);
    drawOutcomes(period);
  }

  function chooseDepartment(slot, category) {
    const previous = departments[slot];
    if (departments[1 - slot] === category) departments[1 - slot] = previous;
    departments[slot] = category;
    for (const select of document.querySelectorAll("select[data-pair]")) {
      select.value = departments[Number(select.dataset.pair)];
    }
    drawPriority();
    drawLinked();
    drawFunnel();
    funnelTable();
  }

  function drawDepartmentRanking(period) {
    const host = byId("department-ranking");
    host.replaceChildren();
    const entries = categories.map(category => {
      const path = row(category, period, "Viewed carted item");
      return {category, count: path.n - path.buyers};
    }).sort((a,b) => b.count - a.count || a.category.localeCompare(b.category));
    const maximum = entries[0].count;
    for (const e of entries) {
      const button = node("button", "ranking-row");
      button.setAttribute("aria-pressed", String(e.category === departments[0]));
      const track = node("span", "ranking-track");
      track.setAttribute("aria-hidden", "true");
      const bar = node("i");
      bar.style.width = (maximum ? 100 * e.count / maximum : 0) + "%";
      track.append(bar);
      button.append(node("span", "", capital(e.category)), track, node("strong", "", count(e.count)));
      button.onclick = () => {
        chooseDepartment(0, e.category);
        byId("priority-dept").focus({preventScroll: true});
      };
      host.append(button);
    }
  }

  // Each qualifying first cart appears in exactly one branch.
  function drawPriority() {
    const cat = byId("priority-dept").value;
    const period = byId("priority-month").value;
    drawDepartmentRanking(period);
    const total = row(cat, period, "All");
    const withoutPurchase = total.n - total.buyers;
    const paths = Array.from(pathNames, ([path, label]) => {
      const r = row(cat, period, path);
      const n = r.n - r.buyers;
      return {path, label, n, base: r.n};
    });
    const byCount = (a, b) => b.n - a.n || a.label.localeCompare(b.label);
    paths.sort(byCount);
    const largest = paths[0];
    const el = table(["Next event", "Shoppers with no purchase", "No-purchase rate within path"],
      monthName(period) + " · " + capital(cat) + " · " + count(total.n) + " qualifying first carts");
    for (const item of paths) {
      const tr = newTableRow(el, "");
      const link = node("a", "", item.label);
      link.href = "#outcome-figure";
      link.onclick = () => {
        currentPath = item.path;
        byId("department").value = cat;
        byId("entry").value = period;
        drawLinked();
        byId("outcome-figure").focus({preventScroll: true});
      };
      // Without scripts the saved chart is readable; the printed labels are plain text.
      tr.cells[0].append(link);
      const quant = tr.insertCell();
      const rate = tr.insertCell();
      quant.append(node("strong", "", count(item.n)));
      const track = node("div", "priority-track");
      track.setAttribute("aria-hidden", "true");
      const bar = node("i", "volume");
      bar.style.width = (largest.n ? 100 * item.n / largest.n : 0) + "%";
      track.append(bar);
      quant.append(track);
      rate.append(node("strong", "", percent(item.n, item.base)), node("small", "", "of " + count(item.base) + " shoppers"));
      if (item.path === "No later event") rate.append(node("small", "", "No later event includes no purchase by definition."));
      if (item.path === "Purchase") rate.append(node("small", "", "The next event was a purchase."));
    }
    byId("priority-chart").replaceChildren(el);
    if (!withoutPurchase) {
      byId("priority-readout").textContent = total.n ? "Every shopper in this selection had a purchase recorded within seven days." : "No qualifying first carts were recorded in this department and month.";
      return;
    }
    byId("priority-readout").textContent = "In " + capital(cat) + ", " + count(largest.n) + " of the "
      + count(withoutPurchase) + " shoppers with no purchase recorded (" + percent(largest.n, withoutPurchase)
      + ") followed the “" + largest.label + "” path. It accounts for the largest number of shoppers in this group.";
  }

  const dots = byId("hero-dots");
  dots.replaceChildren();
  const repeated = row("furniture", "All", "Viewed carted item");
  const allFurniture = row("furniture", "All", "All");
  const rounded = Math.round(100 * (repeated.n - repeated.buyers) / (allFurniture.n - allFurniture.buyers));
  for (let i = 0; i < 100; i++) dots.append(node("i", i < rounded ? "on" : ""));
  const options = byId("outcome-action");
  options.replaceChildren(new Option("All qualifying first carts", "All"));
  const actions = byId("actions");
  actions.replaceChildren();
  Array.from(pathNames.entries()).forEach(([path, label], i) => {
    options.add(new Option(label, path));
    const button = node("button");
    button.id = "action-" + i;
    button.onclick = () => { currentPath = path; drawLinked(); };
    actions.append(button);
  });
  const trendAction = byId("trend-action");
  trendAction.replaceChildren(...Array.from(options.options, o => new Option(o.text, o.value)));
  trendAction.onchange = () => { currentPath = trendAction.value; drawLinked(); };
  byId("origin").onclick = () => { currentPath = "All"; drawLinked(); };
  function choosePeriod(period) {
    byId("entry").value = byId("priority-month").value = period;
    drawPriority();
    drawLinked();
  }
  byId("entry").onchange = () => choosePeriod(byId("entry").value);
  byId("outcome-action").onchange = () => { currentPath = options.value; drawLinked(); };
  byId("outcome-month").onchange = () => choosePeriod(byId("outcome-month").value);
  // The build pre-renders the default state and disables its controls for offline, script-free reading.
  document.querySelectorAll("button:disabled, select:disabled").forEach(el => { el.disabled = false; });
  const sortedCategories = [...categories].sort((a,b) => (a === "Unknown") - (b === "Unknown") || capital(a).localeCompare(capital(b)));
  for (const select of document.querySelectorAll("select[data-pair]")) {
    const slot = Number(select.dataset.pair);
    select.replaceChildren(...sortedCategories.map(cat => new Option(capital(cat), cat)));
    select.value = departments[slot];
    select.onchange = () => chooseDepartment(slot, select.value);
  }
  byId("priority-month").onchange = () => choosePeriod(byId("priority-month").value);
  drawPriority();
  funnelTable();
  drawFunnel();
  drawLinked();
  document.documentElement.dataset.ready = "true";
})();
