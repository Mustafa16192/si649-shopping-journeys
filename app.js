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
      const maxReach = Math.max(120, ...data.funnel.map(r => 40 * Math.ceil(25 * r.carted / r.viewers)));
      byId("intro-scope").textContent = "Across all seven months, out of every 1,000 first-view shoppers in each department, how many reached each step within seven days?";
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
      byId("intro-scope").textContent = "Across all seven months, mean hours from the first department view among shoppers who completed the three steps in order within seven days.";
      const maxHours = Math.max(18, ...data.funnel.map(r => 6 * Math.ceil(r.mean_purchase / 6)));
      for (const r of byDepartment) {
        const band = node("div", "time-row");
        const label = node("strong", "", capital(r.category));
        label.append(node("small", "", count(r.bought) + " buyers"));
        const seconds = Math.round(r.median_purchase_seconds);
        label.append(node("small", "", "Median to purchase: " + Math.floor(seconds / 60) + "m " + seconds % 60 + "s"));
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
        const share = r.n ? 100 * value / r.n : 0;
        part.style.width = share + "%";
        if (share >= 18) part.textContent = percent(value, r.n);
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
    let widest = null;
    Array.from(pathNames.entries()).forEach(([path, label], i) => {
      const branches = departments.map(cat => row(cat, period, path));
      const rates = branches.map((r, j) => totals[j] ? 100 * r.n / totals[j] : null);
      const shares = branches.map((r, j) => percent(r.n, totals[j]));
      const track = node("span", "action-track");
      track.setAttribute("aria-hidden", "true");
      if (rates.every(v => v !== null)) {
        const difference = rates[0] - rates[1];
        if (!widest || Math.abs(difference) > Math.abs(widest.difference)) widest = {label, difference};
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
      button.setAttribute("aria-label", label + ". " + names[0] + " " + shares[0] + ", " + names[1] + " " + shares[1] + ". Follow these shoppers into Figure 3.");
    });
    const note = byId("largest-gap");
    note.replaceChildren();
    if (widest) {
      const gap = Math.abs(widest.difference);
      const higher = names[widest.difference > 0 ? 0 : 1];
      note.append(node("strong", "", "Largest gap. "), gap ? "“" + widest.label + "” was " +
        (gap < 0.05 ? "less than 0.1" : gap.toFixed(1)) + (gap.toFixed(1) === "1.0" ? " percentage point" : " percentage points") + " more common in " + higher + "." :
        "Both departments had the same share on every action.");
    }
    let text = "Figure 3 follows all qualifying first carts in both departments.";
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
