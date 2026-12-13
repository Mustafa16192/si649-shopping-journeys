/* Original aggregate-only exploratory views. No event-level identifiers are loaded. */
"use strict";
(() => {
  const D = window.EDA_DATA;
  const J = window.JOURNEY_DATA;
  if (!D || !J || !window.registerJourneyViews) {
    document.querySelector("#status").textContent =
      "The aggregate data did not load. Reload the page or open the complete dashboard folder.";
    return;
  }
  const $ = (s) => document.querySelector(s);
  const state = {
    period: "All",
    category: "All",
    activity: "events",
    section: "overview",
    mix: "share",
    brand: "purchases",
    duration: "log",
    journeyCompare: "none",
    journeyDenominator: "viewers",
    journeyHorizon: "week",
    journeyTransitions: "share",
    journeySensitivity: "reach",
  };
  // Keep the main series and comparisons consistent with the article.
  const theme = getComputedStyle(document.documentElement);
  const palette = (name) => theme.getPropertyValue(name).trim();
  const colors = [
    palette("--fern"), palette("--clay"), "#7853a5", "#386690",
    "#9c3e60", "#885f24", "#405880", "#6f485c", "#586372",
  ];
  const eventColors = {
    views: colors[0],
    carts: colors[2],
    purchases: colors[1],
    removes: colors[4],
    other: colors[8],
  };
  const names = {
    events: "All events",
    views: "Product views",
    carts: "Add-to-cart events",
    purchases: "Purchase events",
    removes: "Remove-from-cart events",
    other: "Other events",
  };
  const format = new Intl.NumberFormat("en-US");
  const n = (x) => (x == null ? "Not available" : format.format(x));
  const short = d3.format("~s");
  const pct = (x) =>
    Number.isFinite(x)
      ? x > 0 && x < 0.001
        ? "<0.1%"
        : d3.format(".1%")(x)
      : "Not available";
  const dec = (x) =>
    Number.isFinite(x) ? d3.format(",.2f")(x) : "Not available";
  const title = (s) =>
    s === "All"
      ? "All categories"
      : s === "Unknown"
        ? "Unlabeled category"
        : s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const month = (s) =>
    s === "All"
      ? "All seven months"
      : d3.utcFormat("%b %Y")(new Date(s + "-01T00:00:00Z"));
  const catColor = (c) =>
    c === "Unknown"
      ? colors[8]
      : colors[Math.max(0, D.categories.indexOf(c)) % colors.length];
  const ratio = (a, b) => (b > 0 ? a / b : null);
  const selected = (key, category = true) =>
    D[key].filter(
      (r) =>
        r.period === state.period &&
        (!category || r.category === state.category),
    );
  const summary = () =>
    selected("summary")[0] || {
      events: 0,
      users: 0,
      buyers: 0,
      purchases: 0,
      views: 0,
      carts: 0,
      value: 0,
    };
  const allMonthly = () =>
    D.months.map(
      (period) =>
        D.summary.find(
          (r) => r.category === state.category && r.period === period,
        ) || {
          period,
          category: state.category,
          events: 0,
          views: 0,
          carts: 0,
          removes: 0,
          purchases: 0,
          priced: 0,
          mean: null,
          median: null,
          q25: null,
          q75: null,
        },
    );
  const daily = () => {
    const lookup = new Map(
      D.daily
        .filter((r) => r.category === state.category)
        .map((r) => [r.date, r]),
    );
    return selectedMonths().flatMap((m) => {
      const start = new Date(m + "-01T00:00:00Z");
      return d3.utcDays(start, d3.utcMonth.offset(start, 1)).map((date) => {
        const key = d3.utcFormat("%Y-%m-%d")(date);
        const r = lookup.get(key);
        return r
          ? { ...r, value: r.value ?? (r.purchases === 0 ? 0 : null) }
          : {
              date: key,
              category: state.category,
              events: 0,
              views: 0,
              carts: 0,
              purchases: 0,
              users: 0,
              buyers: 0,
              value: 0,
            };
      });
    });
  };
  const selectedMonths = () =>
    state.period === "All" ? D.months : [state.period];
  const scope = () => month(state.period) + " · " + title(state.category);
  const populationScope = () => month(state.period) + " · all categories";
  const trendScope = () => "Seven-month comparison · " + title(state.category);
  const sections = [
    {
      id: "overview",
      title: "When did shoppers buy?",
      label: "Overview",
      intro:
        "Did the busiest days also have the highest share of buyers? Compare the daily traffic chart with the buyer rate in View 3.",
    },
    {
      id: "calendar",
      title: "When activity happens",
      label: "Calendar",
      intro:
        "Compare daily rhythms in UTC. These patterns describe the observed months, not recurring annual seasonality.",
    },
    {
      id: "products",
      title: "Which categories drew shoppers?",
      label: "Products",
      intro:
        "Compare category volume, buyer reach and the recorded product hierarchy. People can appear in multiple categories.",
    },
    {
      id: "prices",
      title: "Brands, prices and concentration",
      label: "Brands & prices",
      intro:
        "Inspect purchase-event prices and brand mix. Use a product-category filter to reduce unlike-product comparisons.",
    },
    {
      id: "sessions",
      title: "Inside recorded sessions",
      label: "Sessions",
      intro:
        "Follow recorded user-session pairs across the complete files. This section uses all categories and the month each session first appears.",
    },
    {
      id: "cohorts",
      title: "Who appears, returns and purchases",
      label: "People & cohorts",
      intro:
        "Follow recorded IDs from their first observed month. These are observed cohorts, not necessarily new customers.",
    },
    {
      id: "quality",
      title: "Gaps in the records",
      label: "Data quality",
      intro:
        "Inspect missing labels, recording differences and identifiers before turning patterns into claims.",
    },
  ];
  sections.push({
    id: "journeys",
    title: "What happens after the first view?",
    label: "Seven-day journeys",
    intro:
      "Some shoppers buy during the first visit. Others return later. View 34 compares those two ways of counting buyers over the same week.",
  });
  const cards = [];
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function add(
    section,
    id,
    heading,
    question,
    what,
    why,
    how,
    render,
    options = {},
  ) {
    cards.push({
      section,
      id,
      heading,
      question,
      what,
      why,
      how,
      render,
      ...options,
    });
  }
  function legend(c, items) {
    const l = el("div", "legend");
    for (const [name, color] of items) {
      const s = el("span");
      const i = el("i");
      i.style.background = color;
      s.append(i, document.createTextNode(name));
      l.append(s);
    }
    c.plot.before(l);
  }
  function readout(c, text) {
    c.body.append(el("p", "readout", text));
  }
  function caveat(c, text) {
    c.body.append(el("p", "caveat", text));
  }
  function table(c, records, columns) {
    c.records = records;
    c.columns = columns;
  }
  function csv(records, columns) {
    const esc = (v) => {
      let s = v == null ? "" : String(v);
      if (typeof v === "string" && /^[\s]*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    return [
      columns.map((x) => esc(x[1])).join(","),
      ...records.map((r) => columns.map(([k]) => esc(r[k])).join(",")),
    ].join("\r\n");
  }
  function save(name, content) {
    const u = URL.createObjectURL(
      new Blob([content], { type: "text/csv;charset=utf-8" }),
    );
    const a = el("a");
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  function renderTable(c) {
    const details = el("details");
    details.append(
      el("summary", "", `Exact values and CSV (${n(c.records.length)} rows)`),
    );
    const wrap = el("div", "table-wrap"),
      t = el("table");
    t.append(el("caption", "", c.heading));
    const head = el("thead"),
      tr = el("tr");
    for (const [, label] of c.columns) {
      const th = el("th", "", label);
      th.scope = "col";
      tr.append(th);
    }
    head.append(tr);
    t.append(head);
    const body = el("tbody");
    for (const r of c.records) {
      const row = el("tr");
      for (const [key, , f] of c.columns)
        row.append(
          el(
            "td",
            "",
            r[key] == null
              ? "Not available"
              : f
                ? f(r[key])
                : typeof r[key] === "number"
                  ? n(r[key])
                  : String(r[key]),
          ),
        );
      body.append(row);
    }
    t.append(body);
    wrap.append(t);
    details.append(wrap);
    const b = el("button", "download", "Download CSV");
    b.addEventListener("click", () =>
      save(
        "eda-" + c.id + "-" + state.period + ".csv",
        csv(c.records, c.columns),
      ),
    );
    details.append(b);
    c.body.append(details);
  }
  function empty(c, message = "No observations match this selection.") {
    c.plot.append(el("p", "empty", message));
  }
  function svg(c, height = 330, minWidth = 440) {
    const width = Math.max(minWidth, Math.floor(c.plot.clientWidth || 640));
    const s = d3
      .select(c.plot)
      .append("svg")
      .attr("width", width)
      .attr("height", height)
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("role", "img")
      .attr("aria-labelledby", c.id + "-svg-title " + c.id + "-svg-desc");
    s.append("title")
      .attr("id", c.id + "-svg-title")
      .text(c.heading);
    s.append("desc")
      .attr("id", c.id + "-svg-desc")
      .text(
        c.question + " Exact values are available in the data table below.",
      );
    return { s, width, height };
  }
  function axText(s, x, y, text, anchor = "middle") {
    s.append("text")
      .attr("class", "axis-label")
      .attr("x", x)
      .attr("y", y)
      .attr("text-anchor", anchor)
      .text(text);
  }
  function shorten(s, len = 24) {
    return s.length > len ? s.slice(0, len - 1) + "…" : s;
  }
  function bars(
    c,
    data,
    xLabel,
    { formatValue = short, color = colors[0], select = false, max = null } = {},
  ) {
    if (!data.length) {
      empty(c);
      return;
    }
    const { s, width, height } = svg(
      c,
      Math.max(220, Math.min(530, 70 + data.length * 29)),
    );
    const left = Math.min(
        310,
        Math.max(115, d3.max(data, (d) => d.label.length) * 6.5 + 24),
        width * 0.36,
      ),
      right = 75,
      bottom = 45,
      top = 12;
    const x = d3
      .scaleLinear()
      .domain([0, max ?? d3.max(data, (d) => d.value) ?? 1])
      .nice()
      .range([left, width - right]);
    if (!x.domain()[1]) x.domain([0, 1]);
    const y = d3
      .scaleBand()
      .domain(data.map((d) => d.label))
      .range([top, height - bottom])
      .padding(0.24);
    s.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(0,${height - bottom})`)
      .call(
        d3
          .axisBottom(x)
          .ticks(5)
          .tickSize(-(height - bottom - top))
          .tickFormat(formatValue),
      );
    s.append("g")
      .attr("transform", `translate(${left},0)`)
      .call(
        d3
          .axisLeft(y)
          .tickSize(0)
          .tickPadding(9)
          .tickFormat((d) => shorten(d, Math.floor((left - 14) / 5.7))),
      )
      .call((g) => g.select(".domain").remove());
    const marks = s
      .append("g")
      .selectAll("rect")
      .data(data)
      .join("rect")
      .attr("class", "mark")
      .attr("x", x(0))
      .attr("y", (d) => y(d.label))
      .attr("width", (d) => Math.max(0, x(d.value) - x(0)))
      .attr("height", y.bandwidth())
      .attr("rx", 2)
      .attr("fill", (d) => d.color || color);
    marks
      .append("title")
      .text((d) => d.label + ": " + (d.exact ?? formatValue(d.value)));
    if (select) s.attr("role", "group");
    if (select)
      marks
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("aria-label", (d) => "Focus " + d.label)
        .on("click", (_, d) => focusCategory(d.category))
        .on("keydown", (e, d) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            focusCategory(d.category);
          }
        });
    s.selectAll(".bar-value")
      .data(data)
      .join("text")
      .attr("x", (d) => x(d.value) + 7)
      .attr("y", (d) => y(d.label) + y.bandwidth() / 2 + 4)
      .style("font-size", "13px")
      .text((d) => formatValue(d.value));
    axText(s, (left + width - right) / 2, height - 4, xLabel);
  }
  function lines(
    c,
    series,
    xLabel,
    yLabel,
    {
      date = false,
      dateFormat = "%b %d",
      percent = false,
      domain = null,
      height = 330,
    } = {},
  ) {
    const values = series
      .flatMap((d) => d.values)
      .filter((d) => Number.isFinite(d.y));
    if (!values.length) {
      empty(c);
      return;
    }
    const { s, width } = svg(c, height, 300);
    const m = { left: 58, right: date ? 31 : 22, top: 26, bottom: 54 };
    const extent = d3.extent(values, (d) => d.x);
    if (+extent[0] === +extent[1]) {
      extent[0] = date ? new Date(+extent[0] - 86400000) : extent[0] - 1;
      extent[1] = date ? new Date(+extent[1] + 86400000) : extent[1] + 1;
    }
    const x = (date ? d3.scaleUtc() : d3.scaleLinear())
      .domain(extent)
      .range([m.left, width - m.right]);
    const y = d3
      .scaleLinear()
      .domain(domain || [0, d3.max(values, (d) => d.y) || 1])
      .nice()
      .range([height - m.bottom, m.top]);
    s.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-(width - m.left - m.right))
          .tickFormat(percent ? d3.format(".0%") : short),
      );
    s.append("g")
      .attr("transform", `translate(0,${height - m.bottom})`)
      .call(
        d3
          .axisBottom(x)
          .tickPadding(10)
          .ticks(Math.max(3, Math.floor(width / 120)))
          .tickFormat(date ? d3.utcFormat(dateFormat) : d3.format("~g")),
      );
    series.forEach((srs, i) => {
      const col = srs.color || colors[i % colors.length];
      const line = d3
        .line()
        .defined((d) => Number.isFinite(d.y))
        .x((d) => x(d.x))
        .y((d) => y(d.y));
      s.append("path")
        .datum(srs.values)
        .attr("d", line)
        .attr("fill", "none")
        .attr("stroke", col)
        .attr("stroke-width", 2.2)
        .attr("stroke-dasharray", i % 2 ? "6 3" : null);
      s.selectAll(".point-" + i)
        .data(srs.values.filter((d) => Number.isFinite(d.y)))
        .join("circle")
        .attr("class", "mark")
        .attr("cx", (d) => x(d.x))
        .attr("cy", (d) => y(d.y))
        .attr("r", srs.values.length > 40 ? 1.9 : 4)
        .attr("fill", col)
        .append("title")
        .text(
          (d) =>
            srs.name +
            " · " +
            (d.label ?? (date ? d3.utcFormat("%Y-%m-%d")(d.x) : d.x)) +
            ": " +
            (percent ? pct(d.y) : dec(d.y)),
        );
    });
    axText(s, m.left, 13, yLabel, "start");
    axText(s, (m.left + width - m.right) / 2, height - 5, xLabel);
    if (series.length > 1)
      legend(
        c,
        series.map((s, i) => [s.name, s.color || colors[i % colors.length]]),
      );
  }
  function stacked(
    c,
    data,
    keys,
    xLabel,
    { percent = false, palette = null } = {},
  ) {
    if (!data.length) {
      empty(c);
      return;
    }
    const { s, width, height } = svg(c, 330);
    const m = { left: 54, right: 14, top: 18, bottom: 58 };
    const x = d3
      .scaleBand()
      .domain(data.map((d) => d.label))
      .range([m.left, width - m.right])
      .padding(0.3);
    const normalized = data.map((d) => {
      const total = d3.sum(keys, (k) => d[k] || 0);
      return {
        ...d,
        ...Object.fromEntries(
          keys.map((k) => [
            k,
            percent ? (total ? (d[k] || 0) / total : 0) : d[k] || 0,
          ]),
        ),
      };
    });
    const y = d3
      .scaleLinear()
      .domain([
        0,
        percent ? 1 : d3.max(normalized, (d) => d3.sum(keys, (k) => d[k])) || 1,
      ])
      .nice()
      .range([height - m.bottom, m.top]);
    s.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-(width - m.left - m.right))
          .tickFormat(percent ? d3.format(".0%") : short),
      );
    s.append("g")
      .attr("transform", `translate(0,${height - m.bottom})`)
      .call(d3.axisBottom(x).tickSize(0))
      .selectAll("text")
      .attr("dy", "1.3em");
    const stack = d3.stack().keys(keys)(normalized);
    stack.forEach((sr, i) =>
      s
        .append("g")
        .selectAll("rect")
        .data(sr)
        .join("rect")
        .attr("class", "mark")
        .attr("x", (d) => x(d.data.label))
        .attr("y", (d) => y(d[1]))
        .attr("width", x.bandwidth())
        .attr("height", (d) => Math.max(0, y(d[0]) - y(d[1])))
        .attr("fill", palette?.[i] || colors[i % colors.length])
        .append("title")
        .text(
          (d) =>
            d.data.label +
            " · " +
            (names[sr.key] || title(sr.key)) +
            ": " +
            (percent ? pct(d[1] - d[0]) : n(d[1] - d[0])),
        ),
    );
    axText(s, (m.left + width - m.right) / 2, height - 5, xLabel);
    legend(
      c,
      keys.map((k, i) => [
        names[k] || title(k),
        palette?.[i] || colors[i % colors.length],
      ]),
    );
  }
  function intervals(c, data, xLabel, { log = false } = {}) {
    if (!data.length) {
      empty(c);
      return;
    }
    const { s, width, height } = svg(c, Math.max(240, data.length * 31 + 70));
    const m = {
      left: Math.min(
        310,
        Math.max(130, d3.max(data, (d) => d.label.length) * 6.5 + 24),
        width * 0.36,
      ),
      right: 34,
      top: 14,
      bottom: 46,
    };
    const x = (log ? d3.scaleSymlog().constant(1) : d3.scaleLinear())
      .domain([0, d3.max(data, (d) => d.p90) || 1])
      .nice()
      .range([m.left, width - m.right]);
    const y = d3
      .scaleBand()
      .domain(data.map((d) => d.label))
      .range([m.top, height - m.bottom])
      .padding(0.3);
    // A logarithmic axis crowds long duration labels on narrow screens.
    const logTicks = [];
    for (const v of [0, 1, 5, 15, 60, 240, 1440, 10080, 43200, 144000]) {
      if (v <= x.domain()[1] && (!logTicks.length || x(v) - x(logTicks.at(-1)) >= 44))
        logTicks.push(v);
    }
    s.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(0,${height - m.bottom})`)
      .call(
        d3
          .axisBottom(x)
          .ticks(4)
          .tickValues(log ? logTicks : null)
          .tickSize(-(height - m.bottom - m.top))
          .tickFormat(short),
      );
    s.append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .tickSize(0)
          .tickPadding(10)
          .tickFormat((d) => shorten(d, Math.floor((m.left - 14) / 5.7))),
      )
      .call((g) => g.select(".domain").remove());
    const g = s.selectAll(".interval").data(data).join("g");
    g.append("line")
      .attr("x1", (d) => x(d.q25))
      .attr("x2", (d) => x(d.p90))
      .attr("y1", (d) => y(d.label) + y.bandwidth() / 2)
      .attr("y2", (d) => y(d.label) + y.bandwidth() / 2)
      .attr("stroke", "#8293ae")
      .attr("stroke-width", 1.6);
    g.append("line")
      .attr("x1", (d) => x(d.q25))
      .attr("x2", (d) => x(d.q75))
      .attr("y1", (d) => y(d.label) + y.bandwidth() / 2)
      .attr("y2", (d) => y(d.label) + y.bandwidth() / 2)
      .attr("stroke", colors[0])
      .attr("stroke-width", 7)
      .attr("stroke-linecap", "round");
    g.append("circle")
      .attr("cx", (d) => x(d.median))
      .attr("cy", (d) => y(d.label) + y.bandwidth() / 2)
      .attr("r", 4.5)
      .attr("fill", colors[1])
      .append("title")
      .text(
        (d) =>
          `${d.label}: median ${dec(d.median)}; 25th ${dec(d.q25)}, 75th ${dec(d.q75)}, 90th ${dec(d.p90)}`,
      );
    axText(s, (m.left + width - m.right) / 2, height - 5, xLabel);
    legend(c, [
      ["25th–75th percentile", colors[0]],
      ["Median", colors[1]],
      ["Thin line reaches the 90th percentile", "#8293ae"],
    ]);
  }
  function heat(
    c,
    data,
    rowLabels,
    colLabels,
    {
      percent = false,
      max = null,
      minimumWidth = 470,
      labelCells = false,
      xLabel = "",
    } = {},
  ) {
    const { s, width } = svg(
      c,
      Math.max(260, rowLabels.length * 32 + 96),
      minimumWidth,
    );
    const height = +s.attr("height"),
      m = { left: 100, right: 22, top: 12, bottom: 65 };
    const x = d3
        .scaleBand()
        .domain(colLabels)
        .range([m.left, width - m.right])
        .padding(0.055),
      y = d3
        .scaleBand()
        .domain(rowLabels)
        .range([m.top, height - m.bottom])
        .padding(0.065);
    const largest = max ?? d3.max(data, (d) => d.value) ?? 1;
    const col = d3
      .scaleSequential(d3.interpolateRgb("#f1f5fc", "#183e81"))
      .domain([0, largest || 1]);
    s.append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(d3.axisLeft(y).tickSize(0).tickPadding(8))
      .call((g) => g.select(".domain").remove());
    s.append("g")
      .attr("transform", `translate(0,${height - m.bottom})`)
      .call(
        d3
          .axisBottom(x)
          .tickSize(0)
          .tickPadding(8)
          .tickFormat((d, i) =>
            colLabels.length > 12 && i % 3 !== 0 ? "" : d,
          ),
      )
      .call((g) => g.select(".domain").remove());
    s.selectAll(".cell")
      .data(data)
      .join("rect")
      .attr("class", "cell mark")
      .attr("x", (d) => x(d.col))
      .attr("y", (d) => y(d.row))
      .attr("width", x.bandwidth())
      .attr("height", y.bandwidth())
      .attr("rx", 2)
      .attr("fill", (d) => (d.value == null ? "#dedede" : col(d.value)))
      .append("title")
      .text(
        (d) =>
          `${d.row} · ${d.col}: ${d.value == null ? "Not observed" : percent ? pct(d.value) : dec(d.value)}`,
      );
    if (labelCells)
      s.selectAll(".cell-text")
        .data(data.filter((d) => d.value != null))
        .join("text")
        .attr("class", "cell-text")
        .attr("x", (d) => x(d.col) + x.bandwidth() / 2)
        .attr("y", (d) => y(d.row) + y.bandwidth() / 2 + 4)
        .attr("text-anchor", "middle")
        .style("font-size", "13px")
        .style("fill", (d) =>
          d.value / (largest || 1) >= 0.62 ? "white" : "#0b1321",
        )
        .text((d) => (percent ? pct(d.value) : short(d.value)));
    axText(s, m.left, height - 27, xLabel, "start");
    const lx = width - 177;
    for (let i = 0; i < 60; i++)
      s.append("rect")
        .attr("x", lx + i * 2)
        .attr("y", height - 19)
        .attr("width", 2)
        .attr("height", 7)
        .attr("fill", col((largest * i) / 59));
    s.append("text")
      .attr("x", lx - 6)
      .attr("y", height - 12)
      .attr("text-anchor", "end")
      .style("font-size", "10px")
      .text("0");
    s.append("text")
      .attr("x", lx + 125)
      .attr("y", height - 12)
      .style("font-size", "10px")
      .text(percent ? pct(largest) : short(largest));
  }
  function scatter(c, data) {
    if (!data.length) {
      empty(c);
      return;
    }
    const { s, width, height } = svg(c, 370);
    const m = { left: 62, right: 28, top: 28, bottom: 55 };
    const x = d3
      .scaleLog()
      .domain([
        Math.max(
          1,
          d3.min(data, (d) => d.users),
        ),
        Math.max(
          2,
          d3.max(data, (d) => d.users),
        ),
      ])
      .nice()
      .range([m.left, width - m.right]);
    const y = d3
      .scaleLinear()
      .domain([0, d3.max(data, (d) => d.rate) || 0.1])
      .nice()
      .range([height - m.bottom, m.top]);
    s.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-(width - m.left - m.right))
          .tickFormat(d3.format(".0%")),
      );
    s.append("g")
      .attr("transform", `translate(0,${height - m.bottom})`)
      .call(d3.axisBottom(x).tickPadding(10).ticks(5, "~s"));
    s.selectAll("circle")
      .data(data)
      .join("circle")
      .attr("class", "mark")
      .attr("cx", (d) => x(d.users))
      .attr("cy", (d) => y(d.rate))
      .attr("r", 5)
      .attr("fill", (d) => catColor(d.category))
      .attr("stroke", "white")
      .attr("stroke-width", 1.2)
      .append("title")
      .text(
        (d) =>
          title(d.category) +
          ": " +
          n(d.users) +
          " users; " +
          pct(d.rate) +
          " buyers",
      );
    const highlighted = [...data].sort((a, b) => b.users - a.users).slice(0, 5);
    s.selectAll(".point-label")
      .data(highlighted)
      .join("text")
      .attr("x", (d) => x(d.users) + (x(d.users) > width - 110 ? -8 : 8))
      .attr("y", (d) => y(d.rate) - 7)
      .attr("text-anchor", (d) => (x(d.users) > width - 110 ? "end" : "start"))
      .style("font-size", "10px")
      .text((d) => title(d.category));
    axText(s, m.left, 14, "Buyers / active users", "start");
    axText(
      s,
      (m.left + width - m.right) / 2,
      height - 6,
      "Distinct active users (logarithmic scale)",
    );
  }
  function controls(c, label, options, current, change) {
    const div = c.body.querySelector(".card-tools") || el("div", "card-tools"),
      lab = el("label", "", label),
      select = el("select");
    select.setAttribute("aria-label", label);
    for (const [value, text] of options) {
      const o = el("option", "", text);
      o.value = value;
      select.append(o);
    }
    select.value = current;
    select.addEventListener("change", () => change(select.value));
    lab.append(select);
    div.append(lab);
    if (!div.isConnected) c.plot.before(div);
  }
  function focusCategory(category) {
    state.category = category;
    $("#category").value = category;
    render();
  }
  function createCard(def) {
    const body = el("article", "card");
    body.id = def.id;
    const heading = el("div", "card-heading");
    heading.append(
      el("span", "card-number", "View " + Number(def.id.slice(1))),
      el("h3", "", def.heading),
    );
    body.append(
      heading,
      el("p", "question", def.question),
      el("span", "scope", (def.scope || scope)()),
    );
    const plot = el("div", "chart");
    body.append(plot);
    $("#charts").append(body);
    const c = { ...def, body, plot, records: [], columns: [] };
    def.render(c);
    if (c.plot.scrollWidth > c.plot.clientWidth + 1) {
      c.plot.before(
        el("p", "scroll-hint", "Scroll horizontally to see the full chart →"),
      );
      c.plot.tabIndex = 0;
      c.plot.setAttribute("role", "region");
      c.plot.setAttribute(
        "aria-label",
        def.heading + ", horizontally scrollable chart",
      );
    }
    const rationale = el("details");
    rationale.append(el("summary", "", "What / why / how"));
    const dl = el("dl");
    for (const [key, text] of [
      ["What", def.what],
      ["Why", def.why],
      ["How", def.how],
    ])
      dl.append(el("dt", "", key), el("dd", "", text));
    rationale.append(dl);
    body.append(rationale);
    if (c.records.length) renderTable(c);
    return c;
  }

  add(
    "overview",
    "v01",
    "Daily activity",
    "Which days saw the most activity?",
    "One day-category aggregate; UTC dates are temporal and event counts quantitative.",
    "Discover trends and locate unusual dates.",
    "A common zero-based scale preserves magnitude; the traffic control changes the event measure.",
    (c) => {
      const data = daily();
      lines(
        c,
        [
          {
            name: names[state.activity],
            values: data.map((r) => ({
              x: new Date(r.date + "T00:00:00Z"),
              y: r[state.activity],
              label: r.date,
            })),
          },
        ],
        "Date (UTC)",
        names[state.activity],
        { date: true },
      );
      const peak = d3.greatest(data, (r) => r[state.activity]);
      if (peak)
        readout(
          c,
          peak[state.activity]
            ? `Daily peak · ${d3.utcFormat("%B %-d, %Y")(new Date(peak.date))} · ${n(peak[state.activity])} ${state.activity === "events" ? "events" : names[state.activity].toLowerCase()}`
            : `No ${names[state.activity].toLowerCase()} in this selection.`,
        );
      caveat(
        c,
        "Event counts include repeated interactions. A traffic spike alone does not identify a campaign, holiday effect or cause.",
      );
      table(c, data, [
        ["date", "Date (UTC)"],
        [state.activity, names[state.activity]],
        ["users", "Distinct active users"],
        ["buyers", "Distinct buyers"],
      ]);
    },
  );
  add(
    "overview",
    "v02",
    "Monthly activity by event type",
    "How much of each month’s activity came from views, cart additions and purchases?",
    "Month-category counts of event types.",
    "Compare the composition and magnitude of recorded activity.",
    "Stacked columns show totals or shares; a shared legend keeps event meanings stable.",
    (c) => {
      controls(
        c,
        "Event mix units",
        [
          ["share", "Share of monthly events"],
          ["count", "Number of events"],
        ],
        state.mix,
        (v) => {
          state.mix = v;
          render();
        },
      );
      const data = allMonthly().map((r) => ({
        ...r,
        label: month(r.period),
        other: r.events - r.views - r.carts - r.purchases - r.removes,
      }));
      const keys = ["views", "carts", "purchases", "removes", "other"].filter(
        (k) => data.some((r) => r[k] > 0),
      );
      stacked(c, data, keys, "Calendar month", {
        percent: state.mix === "share",
        palette: keys.map((k) => eventColors[k]),
      });
      caveat(
        c,
        "These are event frequencies, not a purchase funnel. A person can produce many events and can have an unrecorded stage. Month lengths differ.",
      );
      table(c, data, [
        ["label", "Month"],
        ["events", "All events"],
        ...keys.map((k) => [k, names[k]]),
      ]);
    },
    { scope: trendScope },
  );
  add(
    "overview",
    "v03",
    "Daily buyer rate",
    "What share of active shoppers bought something each day?",
    "Distinct active users and purchasers on the same UTC day and in the same category.",
    "Compare activity-adjusted purchase reach over time.",
    "A line of daily proportions uses an explicit, matching denominator.",
    (c) => {
      const data = daily().map((r) => ({
        ...r,
        rate: ratio(r.buyers, r.users),
      }));
      lines(
        c,
        [
          {
            name: "Daily buyer reach",
            values: data.map((r) => ({
              x: new Date(r.date + "T00:00:00Z"),
              y: r.rate,
              label: r.date,
            })),
          },
        ],
        "Date (UTC)",
        "Buyers / active users",
        { date: true, percent: true },
      );
      const zeroDays = data.filter((r) => r.purchases === 0 && r.views > 0);
      if (zeroDays.length)
        readout(
          c,
          `${zeroDays.length} dates have recorded views but no recorded purchase events: ${zeroDays
            .map((r) => r.date)
            .slice(0, 5)
            .join(
              ", ",
            )}${zeroDays.length > 5 ? " and more" : ""}. Treat these as recording diagnostics, not proof that nobody bought anything.`,
        );
      caveat(
        c,
        "A same-day observed ratio is not the probability that a view causes a purchase. Users can return later, and purchase without a recorded view that day.",
      );
      table(c, data, [
        ["date", "Date"],
        ["users", "Active users"],
        ["buyers", "Buyers"],
        ["rate", "Buyer reach", pct],
      ]);
    },
  );
  add(
    "overview",
    "v04",
    "Daily purchase value",
    "Does the sum of recorded purchase prices move with event volume?",
    "Daily sums of finite nonnegative prices on purchase-event rows.",
    "Identify trends and extremes in recorded purchase value.",
    "A time series keeps day spacing explicit and begins at zero.",
    (c) => {
      const data = daily();
      lines(
        c,
        [
          {
            name: "Purchase-event value",
            values: data.map((r) => ({
              x: new Date(r.date + "T00:00:00Z"),
              y: r.value,
              label: r.date,
            })),
          },
        ],
        "Date (UTC)",
        "Sum of recorded prices",
        { date: true },
      );
      caveat(
        c,
        "Not verified revenue. Quantity, refunds, order IDs and costs are unavailable; the source does not clearly document currency.",
      );
      table(c, data, [
        ["date", "Date"],
        ["purchases", "Purchase events"],
        ["value", "Sum of recorded prices", dec],
      ]);
    },
  );

  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  function calendar() {
    const exposure = Array(7).fill(0);
    for (const m of selectedMonths()) {
      const start = new Date(m + "-01T00:00:00Z");
      for (const date of d3.utcDays(start, d3.utcMonth.offset(start, 1)))
        exposure[(date.getUTCDay() + 6) % 7]++;
    }
    const lookup = new Map(
      selected("clock").map((r) => [r.weekday + "-" + r.hour, r]),
    );
    return Array.from({ length: 168 }, (_, i) => {
      const weekday = Math.floor(i / 24),
        hour = i % 24,
        r = lookup.get(weekday + "-" + hour);
      return {
        weekday: weekdays[weekday],
        hour,
        count: r?.[state.activity] || 0,
        days: exposure[weekday],
        mean: (r?.[state.activity] || 0) / exposure[weekday],
      };
    });
  }
  add(
    "calendar",
    "v05",
    "The weekly activity rhythm",
    "Which weekday-hour combinations have the most activity after accounting for their frequency in the calendar?",
    "Counts by UTC weekday and hour, divided by calendar occurrences of that weekday.",
    "Discover cyclic patterns and compare time-of-week intensity.",
    "A heatmap encodes normalized intensity on one sequential color scale; position identifies weekday and hour.",
    (c) => {
      const data = calendar();
      heat(
        c,
        data.map((r) => ({
          row: r.weekday,
          col: String(r.hour),
          value: r.mean,
        })),
        weekdays,
        Array.from({ length: 24 }, (_, i) => String(i)),
        { minimumWidth: 650, xLabel: "Hour of day (UTC)" },
      );
      const peak = d3.greatest(data, (r) => r.mean);
      readout(
        c,
        `${peak.weekday} at ${String(peak.hour).padStart(2, "0")}:00 UTC has the highest average in this selection: ${dec(peak.mean)} ${names[state.activity].toLowerCase()} per occurrence.`,
      );
      caveat(
        c,
        "The denominator is the number of calendar dates with that weekday, including dates with no matching category activity. UTC is not necessarily a shopper’s local time.",
      );
      table(c, data, [
        ["weekday", "Weekday"],
        ["hour", "Hour UTC"],
        ["count", "Events"],
        ["days", "Calendar occurrences"],
        ["mean", "Events per occurrence", dec],
      ]);
    },
  );
  add(
    "calendar",
    "v06",
    "Weekday comparison",
    "Which days of the week have higher average activity?",
    "Weekday totals divided by the count of matching calendar days.",
    "Compare typical day-of-week volume.",
    "Aligned horizontal bars support exact magnitude comparisons while retaining calendar order.",
    (c) => {
      const data = d3
        .rollups(
          calendar(),
          (v) => ({ count: d3.sum(v, (r) => r.count), days: v[0].days }),
          (r) => r.weekday,
        )
        .map(([label, v]) => ({ label, ...v, mean: v.count / v.days }));
      bars(
        c,
        data.map((r) => ({ ...r, value: r.mean })),
        "Average " + names[state.activity].toLowerCase() + " per day",
      );
      table(c, data, [
        ["label", "Weekday"],
        ["count", "Events"],
        ["days", "Dates"],
        ["mean", "Mean per day", dec],
      ]);
    },
  );
  add(
    "calendar",
    "v07",
    "The hour-of-day profile",
    "Is activity concentrated in a narrow part of the day?",
    "UTC hour totals divided by all calendar days in the selected period.",
    "Summarize a daily cycle.",
    "Ordered hour positions form a line; one scale keeps the high and low hours comparable.",
    (c) => {
      const data = d3
        .rollups(
          calendar(),
          (v) => ({
            count: d3.sum(v, (r) => r.count),
            days: d3.sum(v, (r) => r.days),
          }),
          (r) => r.hour,
        )
        .sort((a, b) => a[0] - b[0])
        .map(([hour, v]) => ({ hour, ...v, mean: v.count / v.days }));
      lines(
        c,
        [
          {
            name: "Hourly average",
            values: data.map((r) => ({ x: r.hour, y: r.mean })),
          },
        ],
        "Hour of day (UTC)",
        "Mean " + names[state.activity].toLowerCase() + " per day",
      );
      table(c, data, [
        ["hour", "Hour UTC"],
        ["count", "Events"],
        ["days", "Days"],
        ["mean", "Average at this hour", dec],
      ]);
    },
  );

  function categoryRows() {
    return D.summary
      .filter((r) => r.period === state.period && r.category !== "All")
      .sort((a, b) => b.events - a.events);
  }
  add(
    "products",
    "v08",
    "Category activity ranking",
    "Which recorded categories account for the most events?",
    "Top-level category event counts, including an explicit unlabeled group.",
    "Identify high-volume categories and compare their sizes.",
    "Sorted bars use length from zero; selecting a bar focuses the dashboard on that category.",
    (c) => {
      const data = categoryRows();
      bars(
        c,
        data.slice(0, 15).map((r) => ({
          label: title(r.category),
          value: r.events,
          category: r.category,
          color: catColor(r.category),
        })),
        "Recorded events",
        { select: true },
      );
      readout(
        c,
        `${n(data.length)} top-level labels are available. The chart shows the 15 largest; the table includes all. Select a bar to focus that category.`,
      );
      table(c, data, [
        ["category", "Top-level category"],
        ["events", "Events"],
        ["users", "Active users"],
        ["purchases", "Purchase events"],
      ]);
    },
    { scope: () => month(state.period) + " · all categories" },
  );
  add(
    "products",
    "v09",
    "Buyer reach by category",
    "Does a high-volume category also reach a larger share of purchasers?",
    "Distinct category purchasers divided by distinct category-active user IDs for the selected period.",
    "Compare normalized category outcomes.",
    "Sorted bars with a shared percentage scale expose differences without confusing them with volume.",
    (c) => {
      const data = categoryRows()
        .map((r) => ({ ...r, rate: ratio(r.buyers, r.users) }))
        .filter((r) => r.rate !== null)
        .sort((a, b) => b.rate - a.rate);
      bars(
        c,
        data.slice(0, 15).map((r) => ({
          label: title(r.category),
          value: r.rate,
          color: catColor(r.category),
          exact: pct(r.rate),
        })),
        "Buyers / active category users",
        { formatValue: pct },
      );
      caveat(
        c,
        "These groups are not randomized and can overlap in people. Product mix and missing category labels affect comparisons. Check the user counts, especially for small groups.",
      );
      table(c, data, [
        ["category", "Category"],
        ["users", "Active users"],
        ["buyers", "Buyers"],
        ["rate", "Buyer reach", pct],
      ]);
    },
    { scope: () => month(state.period) + " · all categories" },
  );
  add(
    "products",
    "v10",
    "The category mix over time",
    "Does the relative mix of recorded activity change across months?",
    "Monthly event counts for the eight largest categories over the full source period; remaining categories form Other.",
    "Compare composition through time with stable group definitions.",
    "100% stacked columns and stable colors make shares comparable across unequal monthly totals.",
    (c) => {
      const top = D.summary
        .filter((r) => r.period === "All" && r.category !== "All")
        .sort((a, b) => b.events - a.events)
        .slice(0, 8)
        .map((r) => r.category);
      const data = D.months.map((m) => {
        const all = D.summary.find(
          (r) => r.period === m && r.category === "All",
        );
        const row = { label: month(m), period: m, Other: all.events };
        for (const cat of top) {
          row[cat] =
            D.summary.find((r) => r.period === m && r.category === cat)
              ?.events || 0;
          row.Other -= row[cat];
        }
        return row;
      });
      stacked(c, data, [...top, "Other"], "Calendar month", {
        percent: true,
        palette: [...top.map(catColor), "#a7b1c2"],
      });
      const changed = D.productConsistency.find(
        (r) => r.field === "category" && r.labels === 2,
      );
      readout(
        c,
        `${n(changed.n)} product IDs have more than one known category code across these files. Category changes can affect the monthly mix; inspect Data quality before interpreting shifts as demand.`,
      );
      caveat(
        c,
        "The category set is chosen once using the whole period. Changing shares can reflect changes in recorded labeling as well as shopping activity.",
      );
      table(c, data, [
        ["label", "Month"],
        ...top.map((k) => [k, title(k)]),
        ["Other", "Other categories"],
      ]);
    },
    { scope: () => "Seven-month comparison · all categories" },
  );
  add(
    "products",
    "v11",
    "Volume and buyer reach together",
    "Are the largest category audiences also the ones with the highest buyer reach?",
    "One point per category; distinct active users and buyer/active-user proportions.",
    "Explore an association and identify categories that differ on two measures.",
    "Horizontal log position handles large size differences; vertical position preserves the percentage measure. Points have equal size.",
    (c) => {
      const data = categoryRows()
        .filter((r) => r.users > 0)
        .map((r) => ({ ...r, rate: r.buyers / r.users }));
      scatter(c, data);
      caveat(
        c,
        "The x-axis is logarithmic. Labels identify the five largest audiences; hover or use the table for every category. Association does not explain why categories differ.",
      );
      table(c, data, [
        ["category", "Category"],
        ["users", "Active users"],
        ["buyers", "Buyers"],
        ["rate", "Buyer reach", pct],
      ]);
    },
    { scope: () => month(state.period) + " · all categories" },
  );
  add(
    "products",
    "v12",
    "The recorded product hierarchy",
    "Which parts of the category taxonomy dominate event volume?",
    "Category-code paths nested under their first taxonomy component; area represents event counts.",
    "Browse a hierarchy and identify large parts within it.",
    "A treemap exposes part-to-whole structure; exact labels and values remain in the table.",
    (c) => {
      const data = D.taxonomy.filter(
        (r) =>
          r.period === state.period &&
          (state.category === "All" || r.category === state.category),
      );
      if (!data.length) {
        empty(c);
        return;
      }
      const { s, width, height } = svg(c, 370, 520),
        root = d3
          .hierarchy({
            name: "Events",
            children: d3
              .groups(data, (r) => r.category)
              .map(([name, v]) => ({
                name,
                children: v.map((r) => ({
                  name: r.taxonomy,
                  value: r.events,
                  category: r.category,
                  purchases: r.purchases,
                })),
              })),
          })
          .sum((d) => d.value || 0)
          .sort((a, b) => b.value - a.value);
      d3
        .treemap()
        .size([width, height])
        .paddingOuter(3)
        .paddingInner(2)
        .paddingTop((d) => (d.depth === 1 ? 19 : 0))(root);
      const g = s
        .selectAll("g.leaf")
        .data(root.leaves())
        .join("g")
        .attr("transform", (d) => `translate(${d.x0},${d.y0})`);
      g.append("rect")
        .attr("width", (d) => d.x1 - d.x0)
        .attr("height", (d) => d.y1 - d.y0)
        .attr("fill", (d) => catColor(d.data.category))
        .attr("opacity", 1)
        .append("title")
        .text((d) => d.data.name + ": " + n(d.value) + " events");
      g.filter((d) => d.x1 - d.x0 > 100 && d.y1 - d.y0 > 35)
        .append("text")
        .attr("x", 6)
        .attr("y", 17)
        .style("fill", "white")
        .style("font-size", "11px")
        .text((d) => shorten(d.data.name, Math.floor((d.x1 - d.x0 - 12) / 6)));
      s.selectAll(".parent")
        .data(root.children)
        .join("text")
        .attr("x", (d) => d.x0 + 5)
        .attr("y", (d) => d.y0 + 14)
        .style("font-size", "11px")
        .text((d) =>
          d.x1 - d.x0 > 90
            ? shorten(title(d.data.name), Math.floor((d.x1 - d.x0) / 6))
            : "",
        );
      caveat(
        c,
        "Area supports an overview, not precise comparison of similar values. Unlabeled category codes form their own branch. All event types are included.",
      );
      table(
        c,
        data.sort((a, b) => b.events - a.events),
        [
          ["category", "Top-level category"],
          ["taxonomy", "Full category code"],
          ["events", "Events"],
          ["purchases", "Purchase events"],
        ],
      );
    },
  );

  add(
    "prices",
    "v13",
    "Brand purchase activity",
    "Which brands lead by recorded purchase count, and does the ranking change when prices are included?",
    "Purchase-event counts and sums of valid prices by brand and selected category-period.",
    "Rank brands and compare two different measures of size.",
    "Sorted bars change measure explicitly; the raw counts and values remain available together.",
    (c) => {
      controls(
        c,
        "Brand ranking measure",
        [
          ["purchases", "Purchase events"],
          ["value", "Sum of recorded purchase prices"],
        ],
        state.brand,
        (v) => {
          state.brand = v;
          render();
        },
      );
      const data = selected("brands").sort(
        (a, b) => (b[state.brand] || 0) - (a[state.brand] || 0),
      );
      bars(
        c,
        data.slice(0, 15).map((r) => ({
          label: r.brand === "Unknown" ? "Unlabeled brand" : r.brand,
          value: r[state.brand] || 0,
          color: r.brand === "Unknown" ? colors[8] : colors[0],
        })),
        state.brand === "purchases"
          ? "Recorded purchase events"
          : "Purchase-event value (recorded units)",
      );
      caveat(
        c,
        "Top 15 of the selected measure. The export retains the union of the top 50 by purchase count and by value, plus unlabeled events. This is not market share or verified revenue.",
      );
      table(c, data, [
        ["brand", "Brand"],
        ["purchases", "Purchase events"],
        ["priced", "Events with valid prices"],
        ["value", "Sum of valid prices", dec],
        ["median", "Median recorded price", dec],
      ]);
    },
  );
  add(
    "prices",
    "v14",
    "The spread of brand prices",
    "Does a brand’s median describe its whole recorded price range?",
    "Purchase-event price quantiles for the twelve brands with most purchase events in the selected category-period.",
    "Compare distributions rather than just averages.",
    "Aligned intervals show the middle 50%, median and 90th percentile on one quantitative axis.",
    (c) => {
      const data = selected("brands")
        .filter((r) => r.priced > 0)
        .sort((a, b) => b.purchases - a.purchases)
        .slice(0, 12)
        .map((r) => ({
          ...r,
          label: r.brand === "Unknown" ? "Unlabeled brand" : r.brand,
        }));
      intervals(c, data, "Recorded purchase-event price (units)");
      caveat(
        c,
        "Price differences can reflect different products or models. Filter to a category before making a brand comparison. Quantiles are exact for the selected period, not averages of monthly quantiles.",
      );
      table(c, data, [
        ["brand", "Brand"],
        ["priced", "Priced purchase events"],
        ["mean", "Mean", dec],
        ["q25", "25th percentile", dec],
        ["median", "Median", dec],
        ["q75", "75th percentile", dec],
        ["p90", "90th percentile", dec],
      ]);
    },
  );
  add(
    "prices",
    "v15",
    "Where purchase prices fall",
    "Are most purchase-event prices low, high, or spread across several ranges?",
    "Counts of finite nonnegative purchase-event prices in explicit, unequal-width ranges.",
    "Summarize a distribution and inspect its tails.",
    "Equal-width category bars encode shares, not density; range labels make the unequal intervals explicit.",
    (c) => {
      const stored = selected("priceBins"),
        total = d3.sum(stored, (r) => r.n);
      const data = D.priceLabels
        .map((label, i) => ({
          label,
          n: stored.find((r) => r.bin === i)?.n || 0,
        }))
        .map((r) => ({ ...r, share: ratio(r.n, total) }));
      bars(
        c,
        data.map((r) => ({ label: r.label, value: r.share || 0 })),
        "Share of valid purchase-event prices",
        { formatValue: pct },
      );
      caveat(
        c,
        "These are price-range categories with different widths, not a continuous density histogram. Zero is included in the first range; invalid and negative prices are excluded and audited separately.",
      );
      table(c, data, [
        ["label", "Recorded price range"],
        ["n", "Purchase events"],
        ["share", "Share", pct],
      ]);
    },
  );
  add(
    "prices",
    "v16",
    "Monthly mean and median price",
    "Does the average move with the middle purchase price, or away from it?",
    "Mean and median of valid purchase-event prices, computed independently for each month-category.",
    "Compare distribution summaries over time and identify possible skew.",
    "Two distinguishable lines share a scale; month spacing is temporal.",
    (c) => {
      const data = allMonthly();
      lines(
        c,
        [
          {
            name: "Mean",
            color: colors[1],
            values: data.map((r) => ({
              x: new Date(r.period + "-01T00:00:00Z"),
              y: r.mean,
              label: month(r.period),
            })),
          },
          {
            name: "Median",
            color: colors[0],
            values: data.map((r) => ({
              x: new Date(r.period + "-01T00:00:00Z"),
              y: r.median,
              label: month(r.period),
            })),
          },
        ],
        "Calendar month",
        "Recorded purchase-event price (units)",
        { date: true },
      );
      caveat(
        c,
        "A changing category mix or product mix can move both measures. This is not a price index for a fixed basket of products.",
      );
      table(c, data, [
        ["period", "Month"],
        ["priced", "Priced purchase events"],
        ["mean", "Mean", dec],
        ["median", "Median", dec],
        ["q25", "25th percentile", dec],
        ["q75", "75th percentile", dec],
      ]);
    },
    { scope: trendScope },
  );
  add(
    "prices",
    "v17",
    "How concentrated are recorded brand purchases?",
    "How much of known-brand purchasing is accounted for by the largest brands?",
    "Brands sorted by purchase-event count, with cumulative event share and rank.",
    "Assess concentration and locate a cumulative share at a chosen rank.",
    "An ordered cumulative line rises from zero to one; exact ranks and shares support inspection.",
    (c) => {
      const data = selected("concentration")[0];
      if (!data || !data.brands) {
        empty(c, "No labeled-brand purchases in this selection.");
        return;
      }
      lines(
        c,
        [
          {
            name: "Cumulative share",
            values: data.points.map((r) => ({ x: r.rank, y: r.share })),
          },
        ],
        "Number of largest brands included",
        "Share of known-brand purchase events",
        { percent: true, domain: [0, 1] },
      );
      const first = data.points.find((r) => r.rank === 1);
      readout(
        c,
        `The largest brand accounts for ${pct(first?.share)} of known-brand purchase events. Labeled brands cover ${pct(ratio(data.knownPurchases, data.allPurchases))} of all purchase events in this selection.`,
      );
      caveat(
        c,
        "Unlabeled brands are excluded from the concentration denominator. The curve uses all known brands, not just those shown in the ranking. This is within-store concentration, not market concentration.",
      );
      table(c, data.points, [
        ["rank", "Largest brands included"],
        ["share", "Cumulative purchase-event share", pct],
      ]);
    },
  );

  function bins(key, labels) {
    const data = D[key].filter((r) => r.period === state.period),
      total = d3.sum(data, (r) => r.n);
    return labels
      .map((label, bin) => ({
        label,
        n: data.find((r) => r.bin === bin)?.n || 0,
      }))
      .map((r) => ({ ...r, share: ratio(r.n, total) }));
  }
  add(
    "sessions",
    "v18",
    "How much is recorded in a session?",
    "Are sessions mostly brief event sequences, or do long sequences account for many sessions?",
    "Number of recorded events per user-session pair, grouped by the session’s first observed month.",
    "Summarize session activity distribution.",
    "Ordered categorical bars retain a zero baseline and show the complete tail group.",
    (c) => {
      const data = bins("sessionSizes", [
        "1",
        "2",
        "3–5",
        "6–10",
        "11–20",
        "21–50",
        "51–100",
        "101+",
      ]);
      bars(
        c,
        data.map((r) => ({ label: r.label + " events", value: r.share || 0 })),
        "Share of recorded sessions",
        { formatValue: pct },
      );
      caveat(
        c,
        "Counts include repeated events. Sessions spanning file boundaries may be incomplete; this is the observed event count, not a complete browsing history.",
      );
      table(c, data, [
        ["label", "Events in session"],
        ["n", "Sessions"],
        ["share", "Share of sessions", pct],
      ]);
    },
    { scope: populationScope },
  );
  add(
    "sessions",
    "v19",
    "Recorded session outcomes",
    "Which recorded combinations are common, and where does a simple view-cart-purchase story break down?",
    "Mutually exclusive session groups based on observed views, carts, first purchase and timestamp order.",
    "Compare outcomes and identify records inconsistent with a simple ordered funnel.",
    "Horizontal bars show group shares without implying that every session passed through all stages.",
    (c) => {
      const data = D.sessionOutcomes
        .filter((r) => r.period === state.period)
        .sort((a, b) => b.n - a.n);
      const total = d3.sum(data, (r) => r.n);
      const items = data.map((r) => ({ ...r, share: ratio(r.n, total) }));
      bars(
        c,
        items.map((r) => ({
          label: r.outcome,
          value: r.share || 0,
          color: r.outcome.startsWith("Purchase") ? colors[1] : colors[0],
        })),
        "Share of recorded sessions",
        { formatValue: pct },
      );
      caveat(
        c,
        "“Without earlier cart” means no earlier recorded cart, not proof that checkout required none. Same-second cart/purchase ties remain separate. These groups are exhaustive and do not overlap.",
      );
      table(c, items, [
        ["outcome", "Observed outcome"],
        ["n", "Sessions"],
        ["share", "Share of sessions", pct],
      ]);
    },
    { scope: populationScope },
  );
  add(
    "sessions",
    "v20",
    "Elapsed session time by outcome",
    "Do sessions with different outcomes have different observed time distributions?",
    "Elapsed minutes between the first and last recorded event of each user-session pair.",
    "Compare session-duration distributions.",
    "Aligned percentile intervals show spread and skew. A labeled log(1 + minutes) scale handles extreme recorded durations; a control restores linear minutes.",
    (c) => {
      controls(
        c,
        "Session duration scale",
        [
          ["log", "Logarithmic: log(1 + minutes)"],
          ["linear", "Linear minutes"],
        ],
        state.duration,
        (v) => {
          state.duration = v;
          render();
        },
      );
      const data = D.sessionOutcomes
        .filter((r) => r.period === state.period)
        .sort((a, b) => b.n - a.n)
        .map((r) => ({ ...r, label: r.outcome }));
      intervals(
        c,
        data,
        state.duration === "log"
          ? "Elapsed minutes · log(1 + minutes) scale"
          : "Elapsed recorded time (minutes)",
        { log: state.duration === "log" },
      );
      readout(
        c,
        `${n(d3.sum(data, (r) => r.longer_day))} of ${n(d3.sum(data, (r) => r.n))} recorded sessions span more than 24 hours. The logarithmic option makes typical intervals visible alongside the extreme tail; positions are not proportional to minutes.`,
      );
      caveat(
        c,
        "Elapsed time includes pauses and is not active attention. Single-event sessions have zero observed duration. Extremely long IDs and boundary truncation can affect interpretation.",
      );
      table(c, data, [
        ["outcome", "Outcome"],
        ["n", "Sessions"],
        ["median", "Median minutes", dec],
        ["q25", "25th percentile", dec],
        ["q75", "75th percentile", dec],
        ["p90", "90th percentile", dec],
        ["mean", "Mean minutes", dec],
        ["longer_day", "Longer than 24 hours"],
      ]);
    },
    { scope: populationScope },
  );
  add(
    "sessions",
    "v21",
    "Products seen before a session purchase",
    "How many distinct products were viewed before the first recorded purchase in a buying session?",
    "Distinct product IDs in view events strictly before the first purchase within the same recorded user-session pair.",
    "Summarize browsing breadth among buying sessions.",
    "Ordered groups use the buying-session denominator; repeated views of one product count once.",
    (c) => {
      const data = bins("browsing", [
        "0",
        "1",
        "2–3",
        "4–5",
        "6–10",
        "11–20",
        "21+",
      ]);
      bars(
        c,
        data.map((r) => ({
          label: r.label + " products",
          value: r.share || 0,
        })),
        "Share of recorded buying sessions",
        { formatValue: pct },
      );
      const diagnostic = D.sessionDiagnostics.find(
        (r) => r.period === state.period,
      );
      if (diagnostic)
        readout(
          c,
          `${n(diagnostic.same_second_sessions)} buying sessions contain a view at the first-purchase second. Those tied views are excluded from the before-purchase count.`,
        );
      caveat(
        c,
        "This is within-session recorded browsing, not the customer’s entire consideration process. A zero count can reflect missing views, same-second ties or a direct purchase.",
      );
      table(c, data, [
        ["label", "Distinct prior products"],
        ["n", "Buying sessions"],
        ["share", "Share of buying sessions", pct],
      ]);
    },
    { scope: populationScope },
  );
  add(
    "sessions",
    "v22",
    "Session purchase incidence over time",
    "What share of observed sessions include at least one recorded purchase?",
    "Buying sessions divided by recorded sessions, assigned to their first observed month.",
    "Compare observed session outcomes across start-month groups.",
    "A common percentage axis supports comparison; the table preserves sample sizes.",
    (c) => {
      const data = D.sessionMonthly.map((r) => ({
        ...r,
        rate: ratio(r.purchased, r.n),
      }));
      lines(
        c,
        [
          {
            name: "Buying sessions",
            values: data.map((r) => ({
              x: new Date(r.month + "-01T00:00:00Z"),
              y: r.rate,
              label: month(r.month),
            })),
          },
        ],
        "Month session first appears",
        "Sessions with purchase / all sessions",
        { date: true, percent: true },
      );
      caveat(
        c,
        "Sessions are grouped by first observed month and use all available recorded events. Last-file sessions may be unfinished. Logging differences, audience mix and unequal observation time limit causal comparisons.",
      );
      table(c, data, [
        ["month", "First observed month"],
        ["n", "Sessions"],
        ["purchased", "Sessions with purchase"],
        ["rate", "Purchase incidence", pct],
        ["purchase_at_first_second", "Purchase at first observed second"],
      ]);
    },
    { scope: () => "Seven-month comparison · all categories" },
  );

  function cohortCells(field) {
    return D.months.flatMap((cohort) =>
      Array.from({ length: 7 }, (_, offset) => {
        const r = D.cohorts.find(
          (x) => x.cohort === cohort && x.offset === offset,
        );
        return {
          row: month(cohort),
          col: String(offset),
          value: r ? ratio(r[field], r.size) : null,
          cohort,
          offset,
          month: r?.month,
          size: r?.size,
          count: r?.[field],
        };
      }),
    );
  }
  add(
    "cohorts",
    "v23",
    "Observed-user retention",
    "After a user first appears in the files, in which later months are they active again?",
    "First-observed-month user cohorts and distinct recorded activity in subsequent calendar months.",
    "Compare cohort trajectories and identify differences at equal elapsed months.",
    "A cohort heatmap aligns age since first observation; gray future cells mean not observed, not zero.",
    (c) => {
      const data = cohortCells("active");
      heat(c, data, D.months.map(month), ["0", "1", "2", "3", "4", "5", "6"], {
        percent: true,
        max: 1,
        labelCells: true,
        xLabel: "Months after first observation",
      });
      caveat(
        c,
        "Month 0 is 100% by definition. First observed does not mean first-ever or acquired. Later cohorts have fewer observable months, and absent activity is not proof of permanent churn.",
      );
      table(c, data, [
        ["cohort", "First observed month"],
        ["offset", "Months since first observation"],
        ["month", "Observation month"],
        ["size", "Cohort users"],
        ["count", "Active users"],
        ["value", "Observed retention", pct],
      ]);
    },
    { scope: () => "All seven months · all categories" },
  );
  add(
    "cohorts",
    "v24",
    "First-observed and returning audiences",
    "How much monthly activity comes from users already seen in an earlier file?",
    "Distinct monthly active users split by whether their first observed month is current or earlier.",
    "Compare audience composition over calendar time.",
    "Stacked columns preserve the total and separate non-overlapping groups.",
    (c) => {
      const data = D.userActivity.map((r) => ({ ...r, label: month(r.month) }));
      stacked(c, data, ["first_observed", "returning"], "Calendar month");
      caveat(
        c,
        "Every October user is first-observed because no earlier files are available. That does not make every October user a newly acquired customer.",
      );
      table(c, data, [
        ["month", "Month"],
        ["users", "Active users"],
        ["first_observed", "First-observed users"],
        ["returning", "Returning recorded users"],
      ]);
    },
    { scope: () => "All seven months · all categories" },
  );
  add(
    "cohorts",
    "v25",
    "Purchase-event frequency per buyer",
    "Are recorded buyers usually associated with one purchase event or many?",
    "Purchase-event counts per distinct recorded buyer during the selected period, across all categories.",
    "Inspect the frequency distribution and its tail.",
    "Ordered categorical bars use buyers as the denominator and retain a final open-ended group.",
    (c) => {
      const data = bins("buyerFrequency", [
        "1",
        "2",
        "3–5",
        "6–10",
        "11–20",
        "21–50",
        "51+",
      ]);
      bars(
        c,
        data.map((r) => ({ label: r.label + " events", value: r.share || 0 })),
        "Share of recorded buyers",
        { formatValue: pct },
      );
      caveat(
        c,
        "Multiple purchase events can belong to one order or session. These are not counts of separate orders, units, repeat visits or loyal customers. The all-month measure is recomputed per user, not summed from monthly buyer counts.",
      );
      table(c, data, [
        ["label", "Purchase events per buyer"],
        ["n", "Distinct buyers"],
        ["share", "Share of buyers", pct],
      ]);
    },
    { scope: populationScope },
  );
  add(
    "cohorts",
    "v26",
    "Cumulative observed buyer reach",
    "What share of each first-observed cohort has a recorded purchase by each elapsed month?",
    "Users with a first recorded purchase by the observation month, divided by their fixed first-observed cohort size.",
    "Compare cumulative event likelihood at matched cohort ages.",
    "An aligned percentage heatmap shows cumulative reach; future cells remain unobserved.",
    (c) => {
      const data = cohortCells("everBuyers");
      heat(c, data, D.months.map(month), ["0", "1", "2", "3", "4", "5", "6"], {
        percent: true,
        max: 1,
        labelCells: true,
        xLabel: "Months after first observation",
      });
      caveat(
        c,
        "This is descriptive cumulative purchase reach, not a causal probability or a lifetime conversion forecast. Month 0 includes different numbers of follow-up days depending on when a user first appeared.",
      );
      table(c, data, [
        ["cohort", "First observed month"],
        ["offset", "Months since first observation"],
        ["month", "Observation month"],
        ["size", "Cohort users"],
        ["count", "Users with observed purchase by this month"],
        ["value", "Cumulative buyer reach", pct],
      ]);
    },
    { scope: () => "All seven months · all categories" },
  );

  const fields = [
    ["category_code", "Category"],
    ["brand", "Brand"],
    ["session_id", "Session"],
    ["price", "Price"],
    ["user_id", "User"],
    ["product_id", "Product"],
    ["category_id", "Cat ID"],
    ["event_type", "Event"],
    ["ts", "Time"],
  ];
  add(
    "quality",
    "v27",
    "Missing fields across the files",
    "Which fields are incomplete, and is that pattern consistent across months?",
    "Missing-value counts divided by all source rows for each month and field.",
    "Identify missingness patterns and compare coverage.",
    "A shared sequential percentage scale avoids rescaling missingness independently per field.",
    (c) => {
      const data = D.profiles.flatMap((p, i) =>
        fields.map(([key, label]) => ({
          row: month(D.months[i]),
          col: label,
          value: p.quality["missing_" + key] / p.rows,
          month: D.months[i],
          field: key,
          missing: p.quality["missing_" + key],
          rows: p.rows,
        })),
      );
      heat(
        c,
        data,
        D.months.map(month),
        fields.map((r) => r[1]),
        {
          percent: true,
          max: d3.max(data, (r) => r.value) || 1,
          labelCells: true,
          minimumWidth: 650,
          xLabel: "Source field",
        },
      );
      caveat(
        c,
        "Missing category and brand labels remain explicit groups elsewhere. Typed fields report missing or unparseable cells; conversion failures are also recorded in source profiles. Missingness may be selective, not random.",
      );
      table(c, data, [
        ["month", "Month"],
        ["field", "Field"],
        ["missing", "Missing cells"],
        ["rows", "Source rows"],
        ["value", "Missing share", pct],
      ]);
    },
    { scope: () => "All source rows · all seven files" },
  );
  add(
    "quality",
    "v28",
    "Audit the recorded event taxonomy",
    "Are all expected event types actually present in each source file?",
    "Raw source event-type counts, including types absent from a month.",
    "Verify recording coverage before interpreting stage behavior.",
    "An exact count matrix keeps zeros and large differences explicit without treating them as funnel stages.",
    (c) => {
      const keys = [
        ...new Set([
          "view",
          "cart",
          "remove_from_cart",
          "purchase",
          ...D.profiles.flatMap((p) => Object.keys(p.event_types)),
        ]),
      ].sort();
      const data = D.profiles.map((p, i) => ({
        month: D.months[i],
        rows: p.rows,
        ...Object.fromEntries(keys.map((k) => [k, p.event_types[k] || 0])),
      }));
      const wrap = el("div", "table-wrap"),
        t = el("table"),
        head = el("thead"),
        hr = el("tr");
      for (const h of ["Month", ...keys]) hr.append(el("th", "", h));
      head.append(hr);
      t.append(head);
      const body = el("tbody");
      for (const r of data) {
        const tr = el("tr");
        for (const k of ["month", ...keys])
          tr.append(el("td", "", typeof r[k] === "number" ? n(r[k]) : r[k]));
        body.append(tr);
      }
      t.append(body);
      wrap.append(t);
      c.plot.append(wrap);
      caveat(
        c,
        "An absent or changed recorded event type may reflect tracking or instrumentation. The source documentation itself has conflicting event-type descriptions, so the actual file counts take precedence.",
      );
      table(c, data, [
        ["month", "Month"],
        ["rows", "Total source rows"],
        ...keys.map((k) => [k, k]),
      ]);
    },
    { scope: () => "All source rows · all seven files" },
  );
  add(
    "quality",
    "v29",
    "Zero, missing and negative prices",
    "How often do source prices require special treatment?",
    "Source-wide counts of zero, negative and missing or unparseable prices.",
    "Audit numeric input coverage and anomalous values.",
    "Stacked columns compare disjoint price-status counts; zero is distinguished from missing.",
    (c) => {
      const data = D.profiles.map((p, i) => ({
        label: month(D.months[i]),
        month: D.months[i],
        zero: p.quality.zero_prices,
        negative: p.quality.negative_prices,
        missing: p.quality.missing_price,
        parse: p.quality.invalid_price,
        rows: p.rows,
      }));
      stacked(c, data, ["zero", "negative", "missing"], "Calendar month");
      caveat(
        c,
        "Zero is an observed price and is included in nonnegative price summaries. Negative and missing prices are excluded from those summaries. Parse failures are a subset of missing, not an extra stack. Counts cover all event types, not only purchases.",
      );
      table(c, data, [
        ["month", "Month"],
        ["rows", "Source rows"],
        ["zero", "Zero prices"],
        ["negative", "Negative prices"],
        ["missing", "Missing / unparseable prices"],
        ["parse", "Parse failures (subset)"],
      ]);
    },
    { scope: () => "All source rows · all seven files" },
  );
  add(
    "quality",
    "v30",
    "Do product labels remain consistent?",
    "Does one product ID map to no known label, one label, or multiple labels over the available period?",
    "Distinct known brands and full category codes associated with each product ID.",
    "Identify ambiguous identity-to-label relationships.",
    "Two 100% columns use the same product denominator and explicit label-count groups.",
    (c) => {
      const keys = ["No known label", "One known label", "Two or more labels"];
      const data = ["brand", "category"].map((field) => ({
        label: title(field),
        ...Object.fromEntries(
          keys.map((k, i) => [
            k,
            D.productConsistency.find(
              (r) => r.field === field && r.labels === i,
            )?.n || 0,
          ]),
        ),
      }));
      stacked(c, data, keys, "Product-label field", {
        percent: true,
        palette: ["#9ba6ba", colors[0], colors[1]],
      });
      caveat(
        c,
        "Multiple labels are a diagnostic, not automatic proof of an error. A taxonomy revision, reassignment or source inconsistency could produce this pattern. Missing labels are excluded when counting known distinct labels.",
      );
      table(c, data, [["label", "Label field"], ...keys.map((k) => [k, k])]);
    },
    { scope: () => "Distinct products · all seven months" },
  );
  add(
    "quality",
    "v31",
    "Missing labels by event type",
    "Could the absence of category or brand labels affect event comparisons differently?",
    "Missing-label counts divided by all rows of each event type in the selected period.",
    "Compare missingness across event classes and identify potential selection effects.",
    "Paired, labeled bars share a 0–100% scale; missing brand and category are separate, potentially overlapping measures.",
    (c) => {
      const data = selected("missingByEvent", false).map((r) => ({
        ...r,
        brandShare: r.missing_brand / r.n,
        categoryShare: r.missing_category / r.n,
      }));
      bars(
        c,
        data.flatMap((r) => [
          {
            label: r.event_type + " · brand",
            value: r.brandShare,
            color: colors[0],
          },
          {
            label: r.event_type + " · category",
            value: r.categoryShare,
            color: colors[1],
          },
        ]),
        "Missing share within each event type",
        { formatValue: pct, max: 1 },
      );
      legend(c, [
        ["Brand missing", colors[0]],
        ["Category code missing", colors[1]],
      ]);
      caveat(
        c,
        "A row can lack both labels, so the two bars must not be added. Excluding unlabeled rows can change the event mix and the populations represented in category comparisons.",
      );
      table(c, data, [
        ["event_type", "Event type"],
        ["n", "Rows"],
        ["missing_brand", "Missing brand"],
        ["brandShare", "Missing brand share", pct],
        ["missing_category", "Missing category"],
        ["categoryShare", "Missing category share", pct],
      ]);
    },
    { scope: () => month(state.period) + " · all categories" },
  );

  window.registerJourneyViews({
    J,
    D,
    state,
    add,
    svg,
    axText,
    legend,
    readout,
    caveat,
    table,
    empty,
    lines,
    bars,
    heat,
    controls,
    render,
    month,
    title,
    n,
    pct,
    dec,
    ratio,
    colors,
  });

  function render() {
    const s = summary();
    const j = J.summary.find(
      (r) => r.period === state.period && r.category === state.category,
    );
    const cover = J.coverage.find(
      (r) => r.period === state.period && r.category === state.category,
    );
    const stats =
      state.section === "journeys"
        ? [
            [
              "Eligible first-view users",
              n(j?.viewers || 0),
              "Seven complete days of follow-up",
            ],
            [
              "Seven-day buyers",
              n(j?.buyers || 0),
              "Recorded purchase in the chosen scope",
            ],
            [
              "Seven-day purchase reach",
              pct(ratio(j?.buyers, j?.viewers)),
              "Buyers / eligible first-view users",
            ],
            [
              "Late entries excluded",
              n((cover?.first_viewers || 0) - (cover?.eligible || 0)),
              "Insufficient follow-up before May 1",
            ],
          ]
        : [
            [
              "Recorded events",
              n(s.events),
              "Repeated interactions are retained",
            ],
            [
              "Distinct active users",
              n(s.users),
              "Within this period and category",
            ],
            [
              "Recorded buyers",
              n(s.buyers),
              "Distinct IDs with a purchase event",
            ],
            [
              "Buyer rate",
              pct(ratio(s.buyers, s.users)),
              "Buyers / active users",
            ],
          ];
    $("#metrics").replaceChildren();
    for (const [label, value, note] of stats) {
      const div = el("div", "metric");
      div.append(
        el("span", "", label),
        el("strong", "", value),
        el("small", "", note),
      );
      $("#metrics").append(div);
    }
    const active = sections.find((s) => s.id === state.section);
    $("#section-title").textContent =
      active?.title || "All " + cards.length + " views";
    $("#section-intro").textContent =
      active?.intro ||
      "Each chart includes a description of the calculation and a table you can download.";
    const notes = {
      overview: "Traffic measure changes the daily activity chart. Monthly comparisons always show all seven months.",
      calendar: "Traffic measure applies to all three charts. Times are in UTC.",
      products: "Select a bar to focus the totals and product hierarchy on one category. Rankings still show every category.",
      prices: "Choose a category to compare prices for similar products. Monthly trends span all seven months.",
      sessions: "Session charts include every category, grouped by the month the visit began. The summary below reflects your filters.",
      cohorts: "Cohort charts include every category. The purchase frequency chart uses the selected month.",
      quality: "The audit covers the full dataset. The last chart uses the selected month across all categories.",
      journeys: "Focus month refers to the first product view. Only shoppers with seven full days of follow-up are included.",
    };
    $("#filter-note").textContent = notes[state.section] ||
      "Each chart identifies its month and category. Traffic measure changes daily activity and the calendar charts.";
    $("#activity").parentElement.hidden =
      !["overview", "calendar", "all"].includes(state.section);
    $("#sections")
      .querySelectorAll("button")
      .forEach((b) =>
        b.setAttribute(
          "aria-current",
          String(b.dataset.section === state.section),
        ),
      );
    $("#charts").replaceChildren();
    let current = null;
    for (const card of cards.filter(
      (c) => state.section === "all" || c.section === state.section,
    )) {
      if (state.section === "all" && current !== card.section) {
        current = card.section;
        const section = sections.find((s) => s.id === current),
          header = el("div", "all-section");
        header.append(el("h2", "", section.title), el("p", "", section.intro));
        $("#charts").append(header);
      }
      createCard(card);
    }
    $("#status").textContent =
      `Showing ${state.section === "all" ? cards.length : cards.filter((c) => c.section === state.section).length} views. Focus: ${month(state.period)}, ${title(state.category)}. Each chart states its own scope.`;
    document.documentElement.dataset.ready = "true";
  }
  for (const m of D.months) {
    const o = el("option", "", month(m));
    o.value = m;
    $("#period").append(o);
  }
  for (const cat of D.categories) {
    const o = el("option", "", title(cat));
    o.value = cat;
    $("#category").append(o);
  }
  for (const section of [...sections, { id: "all", label: "All views" }]) {
    const b = el("button");
    b.dataset.section = section.id;
    b.textContent = section.id === "all" ? `All views (${cards.length})` : section.label;
    b.addEventListener("click", () => {
      if (state.section !== section.id) {
        state.section = section.id;
        location.hash = section.id;
        render();
      }
      revealSection(b);
    });
    $("#sections").append(b);
  }
  function revealSection(button) {
    const strip = $("#sections");
    if (strip.getBoundingClientRect().top <= 0)
      strip.parentElement.scrollIntoView({ block: "start" });
    // Only move the horizontal strip when a tab lies beyond its edges.
    const left = button.offsetLeft;
    if (left < strip.scrollLeft || left + button.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = left - (strip.clientWidth - button.offsetWidth) / 2;
  }
  function sectionFromHash() {
    const id = location.hash.slice(1);
    return id === "all" || sections.some((s) => s.id === id) ? id : "overview";
  }
  state.section = sectionFromHash();
  window.addEventListener("hashchange", () => {
    const section = sectionFromHash();
    if (section !== state.section) {
      state.section = section;
      render();
      revealSection($('#sections [aria-current="true"]'));
    }
  });
  for (const k of ["period", "category", "activity"])
    $("#" + k).addEventListener("change", (e) => {
      state[k] = e.target.value;
      render();
    });
  $("#reset").addEventListener("click", () => {
    Object.assign(state, {
      period: "All",
      category: "All",
      activity: "events",
    });
    for (const k of ["period", "category", "activity"])
      $("#" + k).value = state[k];
    render();
  });
  $("#print").addEventListener("click", () => window.print());
  const source = $("#source-detail");
  source.append(
    el(
      "p",
      "",
      `${n(d3.sum(D.profiles, (p) => p.rows))} complete source events. ${n(D.populationTotals.users)} distinct recorded users and ${n(D.populationTotals.sessions)} user-session pairs across the full available period. Source time zone: UTC. All seven monthly files were processed without row sampling.`,
    ),
  );
  for (const p of D.profiles) {
    const line = el("p");
    const a = el("a", "", p.month + " archive");
    a.href = p.source_url;
    line.append(
      a,
      document.createTextNode(
        " · " +
          n(p.rows) +
          " rows · " +
          p.first_time +
          " to " +
          p.last_time +
          " UTC",
      ),
    );
    source.append(line);
  }
  let timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });
  render();
  if (location.hash) revealSection($('#sections [aria-current="true"]'));
})();
