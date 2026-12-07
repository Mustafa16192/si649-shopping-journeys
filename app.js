"use strict";

(() => {
  const data = JSON.parse(document.getElementById("article-data").textContent);
  const departments = ["furniture", "electronics"];
  const categories = data.funnel.map(r => r.category);
  const seriesClass = cat => departments.indexOf(cat) === 0 ? "series-primary" : "series-comparison";
  const seriesColor = cat => departments.indexOf(cat) === 0 ? "#156256" : "#954129";
  let funnelMode = "reach";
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
  function svgMark(parent, tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
  }
  function axis(labels, className) {
    const el = node("div", "axis " + className);
    el.setAttribute("aria-hidden", "true");
    for (const label of labels) el.append(node("span", "", label));
    return el;
  }
  function departmentKey() {
    const key = node("div", "key");
    for (const cat of departments) {
      const label = node("span");
      label.append(node("i", seriesClass(cat)), document.createTextNode(capital(cat)));
      key.append(label);
    }
    return key;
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

  function drawFunnel(mode) {
    funnelMode = mode;
    const host = byId("intro-chart");
    host.replaceChildren();
    for (const key of ["reach", "time"]) byId(key).setAttribute("aria-pressed", String(key === mode));
    const byDepartment = departments.map(cat => data.funnel.find(r => r.category === cat));
    if (mode === "reach") {
      const maxReach = Math.max(120, ...byDepartment.map(r => 40 * Math.ceil(25 * r.carted / r.viewers)));
      byId("intro-scope").textContent = "Out of every 1,000 first-view shoppers in each department, how many reached each step within seven days?";
      host.append(departmentKey());
      for (const [field, label] of [["carted", "Reached cart"], ["bought", "Then purchased"]]) {
        const stage = node("div", "stage");
        stage.append(node("span", "stage-name", label));
        const bars = node("div", "reach-bars");
        for (const r of byDepartment) {
          const value = r[field] * 1000 / r.viewers;
          const line = node("div", "reach-line");
          const bar = node("div", "reach-bar " + seriesClass(r.category));
          bar.style.width = value / maxReach * 100 + "%";
          const exact = capital(r.category) + ", " + label.toLowerCase() + ", " + Math.round(value) + " per 1,000 viewers";
          line.setAttribute("role", "img");
          line.setAttribute("aria-label", exact);
          line.title = exact + " (" + count(r[field]) + " of " + count(r.viewers) + ")";
          bar.append(node("span", "bar-label", Math.round(value)));
          line.append(bar);
          bars.append(line);
        }
        stage.append(bars);
        host.append(stage);
      }
      host.append(axis([0, 1, 2, 3, 4].map(i => i * maxReach / 4), "reach-axis"));
      byId("intro-note").textContent = "Both stages use the original viewers as their base. A purchase here follows a cart in the same department. The products can differ.";
    } else {
      byId("intro-scope").textContent = "Average elapsed hours from the first category view among shoppers who completed the three steps in order within seven days.";
      const maxHours = Math.max(18, ...byDepartment.map(r => 6 * Math.ceil(r.mean_purchase / 6)));
      for (const r of byDepartment) {
        const band = node("div", "time-row");
        const label = node("strong", "", capital(r.category));
        label.append(node("small", "", count(r.bought) + " buyers"));
        const rail = node("div", "time-rail");
        rail.style.color = seriesColor(r.category);
        const track = node("div", "time-track");
        track.style.width = 100 * r.mean_purchase / maxHours + "%";
        rail.append(track);
        for (const [token, hours, text] of [
          ["start", 0, "View 0"],
          ["cart", r.mean_cart, "Cart " + r.mean_cart.toFixed(2) + " h"],
          ["purchase", r.mean_purchase, "Purchase " + r.mean_purchase.toFixed(2) + " h"]
        ]) {
          const pin = node("span", "time-pin " + token);
          pin.style.left = 100 * hours / maxHours + "%";
          pin.append(node("span", "", text));
          rail.append(pin);
        }
        band.append(label, rail);
        host.append(band);
      }
      host.append(axis([0, 1, 2, 3].map(i => i * maxHours / 3 + " h"), "time-axis"));
      byId("intro-note").textContent = "The same completers contribute to each landmark within a department. Elapsed time includes time between visits.";
    }
  }
  function funnelTable() {
    const el = table(["Department", "First viewers", "Reached cart", "Then purchased", "Mean to cart", "Mean to purchase", "Median to purchase"],
      "Seven-day stage counts and elapsed times among completed journeys");
    departments.forEach(cat => {
      const r = data.funnel.find(record => record.category === cat);
      const tr = newTableRow(el, capital(cat));
      [count(r.viewers), count(r.carted), count(r.bought), r.mean_cart.toFixed(2) + " h", r.mean_purchase.toFixed(2) + " h",
        Math.floor(r.median_purchase_seconds / 60) + "m " + Math.round(r.median_purchase_seconds % 60) + "s"]
        .forEach(value => { tr.insertCell().textContent = value; });
    });
    byId("funnel-table").replaceChildren(el);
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
      button.append(node("span", "", monthName(m)), track, ...shown.map(value => node("span", "", value)));
      button.setAttribute("aria-label", monthName(m) + ", " + departments.map((cat, i) => capital(cat) + " " + shown[i]).join(", ") + ". Filter to this month.");
      button.onclick = () => {
        choosePeriod(m);
        host.querySelector('[data-month="' + m + '"]').focus({preventScroll: true});
      };
      host.append(button);
    }
  }

  function drawOutcomes(period) {
    const branches = currentPath === "All" ? "all qualifying first carts" : "shoppers on the “" + pathNames.get(currentPath) + "” branch";
    byId("outcome-scope").textContent = monthName(period) + ". Each department’s bar follows " + branches + " for seven days from the cart.";
    byId("outcome-action").value = currentPath;
    byId("outcome-month").value = period;
    const strips = byId("strips");
    strips.replaceChildren();
    const el = table(["Department", "Carted item", "Only other items", "No recorded purchase"], "Share and number of shoppers in each outcome");
    for (const cat of departments) {
      const r = row(cat, period, currentPath);
      const outcomes = [r.same_buyers, r.buyers - r.same_buyers, r.n - r.buyers];
      const band = node("div", "barline");
      const label = node("strong", "", capital(cat));
      label.append(node("small", "", count(r.n) + " shoppers"));
      const bar = node("div", "strip");
      bar.setAttribute("aria-hidden", "true");
      for (const [i, value] of outcomes.entries()) {
        const part = node("span", "outcome" + (i + 1));
        part.style.width = (r.n ? 100 * value / r.n : 0) + "%";
        bar.append(part);
      }
      band.append(label, bar);
      if (!r.n) band.append(node("small", "", "No shoppers on this branch in this month."));
      strips.append(band);
      const tr = newTableRow(el, capital(cat));
      for (const value of outcomes) {
        const td = tr.insertCell();
        td.textContent = percent(value, r.n);
        td.append(node("small", "", count(value)));
      }
    }
    byId("counts").replaceChildren(el);
  }

  function drawLinked() {
    const cat = byId("department").value;
    const period = byId("entry").value;
    const total = row(cat, period, "All").n;
    const origin = byId("origin");
    origin.replaceChildren(node("span", "", "All first carts"), node("strong", "", count(total)), node("span", "", capital(cat)));
    origin.setAttribute("aria-pressed", String(currentPath === "All"));
    const svg = byId("branches");
    svg.replaceChildren();
    const width = 76;
    let start = (288 - width) / 2;
    Array.from(pathNames.keys()).forEach((path, i) => {
      const branch = row(cat, period, path);
      const w = total ? width * branch.n / total : 0;
      const dest = 48 * i + 24 - w / 2;
      // Keep each ribbon's thickness proportional from source to destination.
      const d = ["M", 3, start, "C", 125, start, 135, dest, 260, dest, "v", w, "C", 135, dest + w, 125, start + w, 3, start + w, "Z"].join(" ");
      svgMark(svg, "path", { d, fill: path === currentPath ? seriesColor(cat) : "#bccdc3" });
      start += w;
      const button = byId("action-" + i);
      button.setAttribute("aria-pressed", String(path === currentPath));
      button.lastElementChild.textContent = percent(branch.n, total);
    });
    svgMark(svg, "rect", {x: 0, y: (288 - width) / 2, width: 4, height: width, fill: seriesColor(cat)});
    let text = "The outcome chart now follows all qualifying first carts in each department.";
    if (currentPath !== "All") {
      const branch = row(cat, period, currentPath);
      const other = departments.find(d => d !== cat);
      text = count(branch.n) + " of " + count(total) + " qualifying carts in " + capital(cat) + " followed this branch (" + percent(branch.n, total) + ").";
      if (currentPath === "Viewed carted item" && branch.median_next !== null) {
        text += " Median time to the next view was " + Math.round(3600 * branch.median_next) + " seconds.";
      }
      text += " In " + capital(other) + ", " + percent(row(other, period, currentPath).n, row(other, period, "All").n) + " followed the same branch.";
    }
    byId("branch-readout").textContent = text;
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
    drawFunnel(funnelMode);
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
    const sort = byId("priority-sort").value;
    const total = row(cat, period, "All");
    const withoutPurchase = total.n - total.buyers;
    const paths = Array.from(pathNames, ([path, label]) => {
      const r = row(cat, period, path);
      const n = r.n - r.buyers;
      return {path, label, n, base: r.n, rate: r.n ? n / r.n : null};
    });
    const byCount = (a, b) => b.n - a.n || a.label.localeCompare(b.label);
    paths.sort(byCount);
    const largest = paths[0];
    if (sort === "rate") paths.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || byCount(a, b));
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
      for (const [cell, label, fraction, color] of [
        [quant, count(item.n), largest.n ? item.n / largest.n : 0, "volume"],
        [rate, percent(item.n, item.base), item.rate ?? 0, "rate"]
      ]) {
        cell.append(node("strong", "", label));
        const track = node("div", "priority-track");
        track.setAttribute("aria-hidden", "true");
        const bar = node("i", color);
        bar.style.width = 100 * fraction + "%";
        track.append(bar);
        cell.append(track);
      }
      rate.append(node("small", "", "of " + count(item.base) + " shoppers"));
    }
    byId("priority-chart").replaceChildren(el);
    if (!withoutPurchase) {
      byId("priority-readout").textContent = total.n ? "Every shopper in this selection had a purchase recorded within seven days." : "No qualifying first carts were recorded in this department and month.";
      return;
    }
    const comparisonDept = departments.find(other => other !== cat);
    const comparisonPath = row(comparisonDept, period, largest.path);
    const comparisonBase = row(comparisonDept, period, "All");
    const comparisonCount = comparisonPath.n - comparisonPath.buyers;
    byId("priority-readout").textContent = monthName(period) + " · " + capital(cat) + ". Of " + count(withoutPurchase)
      + " shoppers with no purchase recorded, " + count(largest.n) + " (" + percent(largest.n, withoutPurchase)
      + ") followed the “" + largest.label + "” path. In " + capital(comparisonDept) + ", the same path accounts for "
      + count(comparisonCount) + " shoppers (" + percent(comparisonCount, comparisonBase.n - comparisonBase.buyers)
      + " of that department’s no-purchase group).";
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
    button.append(node("span", "", label), node("strong"));
    button.onclick = () => { currentPath = path; drawLinked(); };
    actions.append(button);
  });
  byId("origin").onclick = () => { currentPath = "All"; drawLinked(); };
  byId("reach").onclick = () => drawFunnel("reach");
  byId("time").onclick = () => drawFunnel("time");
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
  byId("priority-sort").onchange = drawPriority;
  drawPriority();
  funnelTable();
  drawFunnel("reach");
  drawLinked();
  document.documentElement.dataset.ready = "true";
})();
