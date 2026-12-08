"use strict";

window.renderDepartmentPrices = function (rows) {
  const bands = ["0–<50", "50–<100", "100–<200", "200–<400", "400–<800", "800+"];
  const number = new Intl.NumberFormat("en-US");
  const compact = new Intl.NumberFormat("en-US", {notation:"compact", maximumFractionDigits:1});
  const percent = ratio => ratio === null ? "—" : (ratio * 100).toFixed(1) + "%";
  const name = category => category === "Unknown" ? "Missing department" :
    category[0].toUpperCase() + category.slice(1).replaceAll("_", " ");
  const byId = id => document.getElementById(id);
  const outcomeName = tally => tally === carted ? "Bought the carted item" : "Bought any item";
  const heatBand = byId("heatmap-band");
  const comparisonBand = byId("comparison-band");
  const handoff = byId("comparison-handoff");
  for (const select of [heatBand, comparisonBand]) {
    select.replaceChildren(...bands.map((label, band) => new Option(label, band)));
  }
  const carted = row => row.buyers;
  const any = row => row.any_buyers;
  const rate = (row, buyers = carted) => row.shoppers ? buyers(row) / row.shoppers : null;
  const byCategory = new Map();
  for (const row of rows) {
    if (!byCategory.has(row.category)) byCategory.set(row.category, []);
    byCategory.get(row.category)[row.band] = row;
  }
  const categories = [...byCategory.keys()].sort((a,b) =>
    a === "Unknown" ? 1 : b === "Unknown" ? -1 : name(a).localeCompare(name(b)));
  const departments = byId("price-departments");
  departments.replaceChildren(...categories.map(category => new Option(name(category), category)));
  const overall = bands.map((_, band) => {
    const totals = {shoppers:0, buyers:0, any_buyers:0};
    for (const category of categories) {
      const row = byCategory.get(category)[band];
      for (const key of Object.keys(totals)) totals[key] += row[key];
    }
    return totals;
  });
  const clear = byId("price-clear");
  const sameButton = byId("price-same");
  const anyButton = byId("price-any");
  const colors = ["#2453a6","#9a4b1f","#126954","#842d70","#6850a5","#4e5d19","#326780",
    "#aa3549","#72542e","#4e537a","#186b75","#9b522d","#585858","#333333"];
  const patterns = ["none","6 4","2 3","9 3 2 3"];
  let buyers = carted;
  let activeBand = 0;
  let highlightedSeries = null;
  const tooltip = byId("comparison-tooltip");
  const plot = tooltip.parentElement;
  const scroller = plot.querySelector(".price-scroll");
  const hideTooltip = () => { tooltip.hidden = true; };
  plot.addEventListener("pointerleave", event => {
    if (event.pointerType !== "touch") hideTooltip();
  });
  plot.addEventListener("focusout", event => {
    if (!plot.contains(event.relatedTarget)) hideTooltip();
  });
  scroller.addEventListener("scroll", () => {
    if (!tooltip.classList.contains("dp-tooltip-docked")) hideTooltip();
  }, {passive:true});
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") hideTooltip();
  });
  document.addEventListener("pointerdown", event => {
    if (!plot.contains(event.target)) hideTooltip();
  });

  function header(table, labels) {
    const row = table.createTHead().insertRow();
    for (const label of labels) {
      const cell = document.createElement("th");
      cell.textContent = label;
      cell.scope = "col";
      row.append(cell);
    }
  }

  function svg(parent, tag, attributes, label) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (label) node.textContent = label;
    parent.append(node);
    return node;
  }

  function counts(row, tally, unit = "shoppers") {
    if (!row.shoppers) return "No eligible shoppers";
    return number.format(tally(row)) + " of " + number.format(row.shoppers) +
      " " + unit + " (" + percent(rate(row,tally)) + ")";
  }

  function drawComparison() {
    hideTooltip();
    sameButton.setAttribute("aria-pressed", String(buyers === carted));
    anyButton.setAttribute("aria-pressed", String(buyers === any));
    const selected = Array.from(departments.selectedOptions, option => option.value);
    clear.hidden = selected.length === 0;
    const series = selected.length ? selected.map(category => byCategory.get(category)) : [overall];
    const unit = selected.length ? "shoppers" : "shopper–department entries";
    const labels = selected.length ? selected.map(name) : ["Storewide pooled rate"];
    const style = selected.length ? selected.map(category => {
      const index = categories.indexOf(category);
      return {color:colors[index % colors.length], dash:patterns[index % patterns.length]};
    }) : [{color:colors[0],dash:patterns[0]}];
    const legend = byId("department-legend");
    const isolate = labels.length > 4;
    byId("comparison-legend-hint").hidden = !isolate;
    legend.replaceChildren(...labels.map((label, i) => {
      const item = document.createElement(isolate ? "button" : "span");
      if (isolate) {
        item.type = "button";
        item.dataset.series = label;
        item.setAttribute("aria-pressed", "false");
      }
      const marker = svg(item,"svg",{viewBox:"0 0 24 8",width:24,height:8,"aria-hidden":"true"});
      svg(marker,"line",{x1:0,y1:4,x2:24,y2:4,stroke:style[i].color,"stroke-width":3,
        "stroke-dasharray":style[i].dash});
      item.append(label);
      return item;
    }));

    const host = byId("department-comparison");
    host.replaceChildren();
    const chart = svg(host,"svg",{viewBox:"0 0 680 306", role:"group",
      "aria-label":"Purchase rate by price of the carted item. Select a price band for exact counts."});
    const top = 26, bottom = 238, left = 64, right = 643;
    const step = (right-left)/(bands.length-1);
    const x = band => left + step * band;
    const y = value => bottom - value * (bottom-top);
    const highlight = svg(chart,"rect",{y:top,width:44,height:bottom-top,rx:5,class:"dp-highlight"});
    for (const tick of [0,.25,.5,.75,1]) {
      svg(chart,"line",{x1:left,x2:right,y1:y(tick),y2:y(tick),class:"dp-grid"});
      svg(chart,"text",{x:left-11,y:y(tick)+4,"text-anchor":"end"},Math.round(tick*100)+"%");
    }
    svg(chart,"text",{x:(right+left)/2,y:291,"text-anchor":"middle"},"Recorded price of carted item");

    series.forEach((entries,i) => {
      const marks = svg(chart,"g",{"data-marks":labels[i]});
      let path = "", hasPrevious = false;
      entries.forEach((row,band) => {
        const value = rate(row,buyers);
        if (value !== null) path += (hasPrevious ? " L" : " M") + x(band) + " " + y(value);
        hasPrevious = value !== null;
      });
      svg(marks,"path",{d:path,stroke:style[i].color,fill:"none","stroke-width":2,
        "stroke-dasharray":style[i].dash, "data-series":labels[i]});
      entries.forEach((row,band) => {
        const value = rate(row,buyers);
        if (value === null) return;
        svg(marks,"circle",{cx:x(band),cy:y(value),r:4,fill:style[i].color});
        if (series.length > 2) return;
        const other = series[1-i] ? rate(series[1-i][band],buyers) : null;
        const close = other !== null && Math.abs(y(value)-y(other)) < 20;
        const offset = close && (value < other || (value === other && i === 1)) ? 18 : -10;
        svg(marks,"text",{x:x(band),y:y(value)+offset,"text-anchor":"middle",
          class:"dp-value",style:"fill:"+style[i].color},percent(value));
      });
    });

    if (!isolate || !labels.includes(highlightedSeries)) highlightedSeries = null;
    const emphasize = () => {
      chart.querySelectorAll("[data-marks]").forEach(marks =>
        marks.classList.toggle("dp-muted", highlightedSeries !== null && marks.dataset.marks !== highlightedSeries));
      legend.querySelectorAll("button").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.series === highlightedSeries)));
    };
    legend.querySelectorAll("button").forEach(button => {
      button.onclick = () => {
        highlightedSeries = highlightedSeries === button.dataset.series ? null : button.dataset.series;
        emphasize();
      };
    });
    emphasize();

    const buttons = [];
    let tooltipBand;
    function showTooltip(band, target, pointer) {
      if (tooltip.hidden || tooltipBand !== band) {
        tooltipBand = band;
        const heading = document.createElement("strong");
        heading.textContent = bands[band] + " · " + outcomeName(buyers);
        const list = document.createElement("ul");
        labels.forEach((label,i) => {
          const row = series[i][band];
          const item = document.createElement("li");
          const title = document.createElement("span");
          const figure = document.createElement("span");
          title.textContent = label;
          title.style.setProperty("--dp-series",style[i].color);
          figure.textContent = counts(row,buyers,unit);
          item.append(title,figure);
          list.append(item);
        });
        tooltip.replaceChildren(heading,list);
        tooltip.hidden = false;
      }
      const bounds = plot.getBoundingClientRect();
      const docked = bounds.width < 530 || labels.length > 4 ||
        pointer?.pointerType === "touch" || window.matchMedia("(hover: none)").matches;
      tooltip.classList.toggle("dp-tooltip-docked",docked);
      if (docked) return;

      const anchor = target.getBoundingClientRect();
      const width = tooltip.offsetWidth;
      const height = tooltip.offsetHeight;
      const cursorX = pointer?.clientX ?? (anchor.left + anchor.right)/2;
      const cursorY = pointer?.clientY ?? anchor.top + anchor.height/2;
      const side = cursorX + width + 14 < bounds.right ? cursorX + 12 : cursorX - width - 12;
      const minY = Math.max(bounds.top + 4,4);
      const maxY = Math.max(minY,Math.min(bounds.bottom,window.innerHeight)-height-4);
      tooltip.style.left = Math.max(4,Math.min(side-bounds.left,bounds.width-width-4))+"px";
      tooltip.style.top = Math.max(minY,Math.min(cursorY-height-12,maxY))-bounds.top+"px";
    }

    function selectBand(band) {
      activeBand = band;
      highlight.setAttribute("x", x(band)-22);
      comparisonBand.value = String(band);
      const heading = document.createElement("strong");
      heading.textContent = bands[band] + " · " + outcomeName(buyers);
      const list = document.createElement("ul");
      labels.forEach((label,i) => {
        const item = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = label;
        item.append(name, counts(series[i][band],buyers,unit));
        list.append(item);
      });
      byId("comparison-detail").replaceChildren(heading,list);
      buttons.forEach((button,i) => button.setAttribute("aria-pressed",String(i === band)));
    }
    comparisonBand.onchange = () => {
      hideTooltip();
      selectBand(Number(comparisonBand.value));
    };
    bands.forEach((label,band) => {
      const button = svg(chart,"g",{role:"button",tabindex:0,class:"dp-band",
        "aria-label":label + ". " + labels.map((dept,i) => dept + ": " + counts(series[i][band],buyers,unit)).join(". ")});
      buttons.push(button);
      const hitLeft = Math.max(4,x(band)-step/2);
      const hitRight = Math.min(676,x(band)+step/2);
      const target = svg(button,"rect",{x:hitLeft,y:top-4,width:hitRight-hitLeft,height:253,rx:5,class:"dp-target"});
      svg(button,"text",{x:x(band),y:262,"text-anchor":"middle"},label);
      function activate(event) {
        selectBand(band);
        const pointer = event.type === "click" && event.detail ? event : undefined;
        showTooltip(band,target,pointer);
      }
      button.addEventListener("pointermove",event => {
        if (event.pointerType !== "touch") showTooltip(band,target,event);
      });
      button.addEventListener("focus",activate);
      button.addEventListener("click",activate);
      button.addEventListener("keydown",event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate(event);
        }
      });
    });
    selectBand(activeBand);

    const table = byId("department-price-table");
    table.replaceChildren();
    header(table,["Price band", ...labels]);
    const body = table.createTBody();
    bands.forEach((label,band) => {
      const row = body.insertRow();
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = label;
      row.append(heading);
      series.forEach(entries => { row.insertCell().textContent = counts(entries[band],buyers,unit); });
    });
  }

  const lowVolume = row => row.shoppers > 0 && row.shoppers < 100;
  let inspectedCategory = "electronics";
  function inspect(row) {
    inspectedCategory = row.category;
    byId("heatmap-detail").textContent = name(row.category) + " · " + bands[row.band] +
      " · " + counts(row,carted) + (lowVolume(row) ? " · Small group" : "");
  }

  const heatLevels = [
    {max:.25,label:"Under 25%"},
    {max:.35,label:"25–<35%"},
    {max:.45,label:"35–<45%"},
    {max:.55,label:"45–<55%"},
    {max:Infinity,label:"55% and up"}
  ];
  const key = byId("heatmap-key");
  key.replaceChildren(...[...heatLevels.map(level => level.label), "Fewer than 100 shoppers", "No eligible shoppers"].map((label,i) => {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "heat-swatch";
    swatch.dataset.heat = ["low-volume","missing"][i - heatLevels.length] ?? i;
    swatch.setAttribute("aria-hidden","true");
    item.append(swatch,label);
    return item;
  }));

  const heatmap = byId("department-heatmap");
  heatmap.replaceChildren();
  heatmap.createCaption().textContent = "Cart price (recorded units)";
  header(heatmap,["Department", ...bands]);
  Array.from(heatmap.tHead.rows[0].cells).slice(1).forEach((cell,band) => cell.dataset.band = band);
  const body = heatmap.createTBody();
  let openedCell;
  const showMobileBand = () => {
    heatmap.querySelectorAll("[data-band]").forEach(cell => {
      cell.toggleAttribute("data-mobile-active", cell.dataset.band === heatBand.value);
    });
  };
  heatBand.onchange = () => {
    showMobileBand();
    inspect(byCategory.get(inspectedCategory)[Number(heatBand.value)]);
  };
  for (const category of categories) {
    const tr = body.insertRow();
    const label = document.createElement("th");
    label.scope = "row";
    label.textContent = name(category);
    tr.classList.toggle("heat-missing-department", category === "Unknown");
    tr.append(label);
    for (const row of byCategory.get(category)) {
      const cell = tr.insertCell();
      cell.dataset.band = row.band;
      const conversion = rate(row);
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-label",name(category) + ", " + bands[row.band] +
        ": " + counts(row,carted) + (lowVolume(row) ? ". Small group" : "") + ". Open in Figure 4.");
      button.setAttribute("aria-pressed", "false");
      button.dataset.heat = conversion === null ? "missing" : lowVolume(row) ? "low-volume" : heatLevels.findIndex(level => conversion < level.max);
      const value = document.createElement("strong");
      value.textContent = percent(conversion);
      const volume = document.createElement("small");
      volume.textContent = compact.format(row.shoppers);
      button.append(value,volume);
      button.addEventListener("pointerenter",() => inspect(row));
      button.addEventListener("focus",() => inspect(row));
      button.addEventListener("click",() => {
        inspect(row);
        openedCell?.setAttribute("aria-pressed", "false");
        openedCell = button;
        openedCell.setAttribute("aria-pressed", "true");
        heatBand.value = String(row.band);
        showMobileBand();
        const option = Array.from(departments.options).find(item => item.value === category);
        option.selected = true;
        activeBand = row.band;
        buyers = carted;
        departments.dispatchEvent(new Event("change", {bubbles:true}));
        handoff.textContent = "From Figure 3 · " + name(category) + " · " + bands[row.band] +
          " · " + outcomeName(carted);
        handoff.hidden = false;
        byId("price-comparison").scrollIntoView({block:"start"});
        handoff.focus({preventScroll:true});
      });
      cell.append(button);
    }
  }
  function updateComparison() {
    handoff.hidden = true;
    drawComparison();
  }
  departments.onchange = updateComparison;
  clear.onclick = () => {
    departments.selectedIndex = -1;
    updateComparison();
    departments.focus({preventScroll:true});
  };
  sameButton.onclick = () => { buyers = carted; updateComparison(); };
  anyButton.onclick = () => { buyers = any; updateComparison(); };
  showMobileBand();
  inspect(byCategory.get("electronics")[0]);
  drawComparison();
};
