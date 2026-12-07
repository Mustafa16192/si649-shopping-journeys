/* Seven-day cohorts are separate from activity-month and session-month summaries. */
"use strict";
window.registerJourneyViews = function (api) {
  const {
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
  } = api;
  const scope = () =>
    `${month(state.period)} first-view cohort · ${title(state.category)} · seven-day follow-up`;
  const selected = (key, period = state.period) =>
    J[key].filter((r) => r.period === period && r.category === state.category);
  const summary = (period = state.period) => selected("summary", period)[0];
  const choose = (key, value) => {
    state[key] = value;
    render();
  };
  const explain =
    "One entry per user and recorded category, at the first observed view in all seven files. “All categories” is computed independently per user. Purchases count from entry up to, but not including, seven days later. The final seven days cannot supply new eligible entries.";
  const basics = [
    ["viewers", "Eligible first-view users"],
    ["buyers", "Seven-day buyers"],
    ["comparable_viewers", "Users with unambiguous initial session"],
    ["comparable_buyers", "Seven-day buyers in that subset"],
    ["initial_buyers", "Buyers also purchasing in the initial session"],
  ];

  add(
    "journeys",
    "v32",
    "When does a recorded view become a purchase?",
    "What share of first-view users have a recorded purchase by each elapsed time?",
    "User-category first-view cohorts with complete seven-day follow-up; exact cumulative purchase counts at fixed elapsed-time landmarks.",
    "Compare purchase timing and event likelihood with an explicitly shared follow-up horizon.",
    "Cumulative curves share axes. Compare a second entry-month cohort, zoom time, or change the denominator without silently changing it.",
    (c) => {
      const primary = summary();
      if (!primary) {
        empty(
          c,
          "No eligible first-view cohort in this selection. Try another month or category.",
        );
        return;
      }
      controls(
        c,
        "Journey comparison cohort",
        [["none", "No second cohort"], ...D.months.map((m) => [m, month(m)])],
        state.journeyCompare,
        (v) => choose("journeyCompare", v),
      );
      controls(
        c,
        "Purchase curve denominator",
        [
          ["viewers", "All eligible first-view users"],
          ["buyers", "Only users who purchase within seven days"],
        ],
        state.journeyDenominator,
        (v) => choose("journeyDenominator", v),
      );
      controls(
        c,
        "Journey time window",
        [
          ["week", "Seven days"],
          ["day", "First 24 hours"],
          ["hour", "First 60 minutes"],
        ],
        state.journeyHorizon,
        (v) => choose("journeyHorizon", v),
      );
      const maxSeconds =
        state.journeyHorizon === "hour"
          ? 3600
          : state.journeyHorizon === "day"
            ? 86400
            : 604800;
      const unit = state.journeyHorizon === "hour" ? 60 : 3600;
      const periods = [state.period];
      if (
        state.journeyCompare !== "none" &&
        !periods.includes(state.journeyCompare)
      )
        periods.push(state.journeyCompare);
      const records = periods.flatMap((period) =>
        selected("curves", period).map((r) => ({
          ...r,
          cohort: month(period),
          elapsedHours: r.seconds / 3600,
          denominator: r[state.journeyDenominator],
          share: ratio(r.buyersBy, r[state.journeyDenominator]),
        })),
      );
      const series = periods.map((period, i) => ({
        name: month(period),
        color: colors[i],
        values: records
          .filter((r) => r.period === period && r.seconds <= maxSeconds)
          .map((r) => ({
            x: r.seconds / unit,
            y: r.share,
            label: r.seconds / unit + " " + (unit === 60 ? "minutes" : "hours"),
          })),
      }));
      lines(
        c,
        series,
        unit === 60
          ? "Minutes after first observed view"
          : "Hours after first observed view",
        state.journeyDenominator === "viewers"
          ? "Share of eligible first-view users"
          : "Share of seven-day buyers",
        {
          percent: true,
          domain: [
            0,
            state.journeyDenominator === "buyers"
              ? 1
              : d3.max(periods, (period) => {
                  const r = summary(period);
                  return r ? ratio(r.buyers, r.viewers) : null;
                }) || 1,
          ],
        },
      );
      readout(
        c,
        `${n(primary.buyers)} of ${n(primary.viewers)} eligible users (${pct(ratio(primary.buyers, primary.viewers))}) have a recorded purchase within seven days. ${n(primary.zero_delay_buyers)} first purchases share the first-view timestamp, so their within-second order is unknown.`,
      );
      caveat(
        c,
        explain +
          " Points show exact cumulative counts at the listed landmarks; connecting lines guide the eye. Zooming keeps the same denominator and vertical scale. A pooled-versus-month comparison overlaps in users; it is descriptive, not a randomized experiment. Category labels can change, as audited below.",
      );
      table(c, records, [
        ["cohort", "First-view cohort"],
        ["elapsedHours", "Elapsed hours", dec],
        ["buyersBy", "Purchasers by this time"],
        ["denominator", "Selected denominator"],
        ["viewers", "All eligible users"],
        ["buyers", "All seven-day buyers"],
        ["share", "Cumulative share", pct],
      ]);
    },
    { scope, wide: true },
  );

  add(
    "journeys",
    "v33",
    "Does the average describe a typical buyer?",
    "How do the mean and median wait to purchase change across first-view cohorts?",
    "Exact elapsed-time summaries among users with a purchase within seven days, grouped by first-view month.",
    "Compare central tendency and skew across cohorts with equal maximum follow-up.",
    "Mean and median lines share an hour scale; the table adds quartiles, the 90th percentile and cohort sizes.",
    (c) => {
      const data = D.months.map(
        (period) =>
          summary(period) || {
            period,
            viewers: 0,
            buyers: 0,
            mean_hours: null,
            median_hours: null,
          },
      );
      lines(
        c,
        [
          {
            name: "Mean among seven-day buyers",
            color: colors[1],
            values: data.map((r) => ({
              x: new Date(r.period + "-01T00:00:00Z"),
              y: r.mean_hours,
              label: month(r.period),
            })),
          },
          {
            name: "Median among seven-day buyers",
            color: colors[0],
            values: data.map((r) => ({
              x: new Date(r.period + "-01T00:00:00Z"),
              y: r.median_hours,
              label: month(r.period),
            })),
          },
        ],
        "Month of first observed view",
        "Elapsed hours to first recorded purchase",
        { date: true, dateFormat: "%b %Y" },
      );
      caveat(
        c,
        "These summaries exclude users without a purchase inside the window. They describe elapsed time, not active browsing, and are not the typical experience of all viewers. Later first-view cohorts have different users; April includes only entries with follow-up completed before May 1.",
      );
      table(c, data, [
        ["period", "First-view month"],
        ["viewers", "Eligible first-view users"],
        ["buyers", "Seven-day buyers"],
        ["mean_hours", "Mean hours", dec],
        ["median_hours", "Median hours", dec],
        ["q25_hours", "25th percentile hours", dec],
        ["q75_hours", "75th percentile hours", dec],
        ["p90_hours", "90th percentile hours", dec],
      ]);
    },
    {
      scope: () =>
        `Seven first-view cohorts · ${title(state.category)} · buyers within seven days`,
      wide: true,
    },
  );

  add(
    "journeys",
    "v34",
    "What would an initial-session measure miss?",
    "How many additional buyers appear when the observation window extends beyond the initial recorded session?",
    "Users with one unambiguous nonmissing session ID at entry; initial-session and seven-day purchase incidence use that same denominator.",
    "Compare nested observed outcomes and quantify the buyers missed by a session-only measure.",
    "Connected dots align two proportions for each cohort; the line length is the percentage-point gap.",
    (c) => {
      const data = (
        state.period === "All"
          ? J.summary.filter((r) => r.category === state.category)
          : selected("summary")
      )
        .sort((a, b) =>
          a.period === "All"
            ? -1
            : b.period === "All"
              ? 1
              : a.period.localeCompare(b.period),
        )
        .map((r) => ({
          ...r,
          label: month(r.period),
          initial: ratio(r.initial_buyers, r.comparable_viewers),
          week: ratio(r.comparable_buyers, r.comparable_viewers),
          additional: r.comparable_buyers - r.initial_buyers,
          missed: ratio(
            r.comparable_buyers - r.initial_buyers,
            r.comparable_buyers,
          ),
        }));
      const visible = data.filter((r) => r.comparable_viewers > 0);
      if (!visible.length) {
        empty(
          c,
          "No users with an unambiguous initial recorded session in this cohort.",
        );
        return;
      }
      const { s, width, height } = svg(
        c,
        Math.max(240, visible.length * 39 + 80),
        560,
      );
      const m = { left: 135, right: 95, top: 18, bottom: 48 };
      const x = d3
        .scaleLinear()
        .domain([0, d3.max(visible, (r) => r.week) || 0.1])
        .nice()
        .range([m.left, width - m.right]);
      const y = d3
        .scaleBand()
        .domain(visible.map((r) => r.label))
        .range([m.top, height - m.bottom])
        .padding(0.35);
      s.append("g")
        .attr("class", "grid")
        .attr("transform", `translate(0,${height - m.bottom})`)
        .call(
          d3
            .axisBottom(x)
            .ticks(5)
            .tickSize(-(height - m.top - m.bottom))
            .tickFormat(d3.format(".0%")),
        );
      s.append("g")
        .attr("transform", `translate(${m.left},0)`)
        .call(d3.axisLeft(y).tickSize(0).tickPadding(10))
        .call((g) => g.select(".domain").remove());
      const g = s.selectAll(".paired").data(visible).join("g");
      g.append("line")
        .attr("x1", (r) => x(r.initial))
        .attr("x2", (r) => x(r.week))
        .attr("y1", (r) => y(r.label) + y.bandwidth() / 2)
        .attr("y2", (r) => y(r.label) + y.bandwidth() / 2)
        .attr("stroke", "#a8bcb0")
        .attr("stroke-width", 4);
      for (const [key, color] of [
        ["initial", colors[0]],
        ["week", colors[1]],
      ])
        g.append("circle")
          .attr("cx", (r) => x(r[key]))
          .attr("cy", (r) => y(r.label) + y.bandwidth() / 2)
          .attr("r", 5)
          .attr("fill", color)
          .append("title")
          .text(
            (r) =>
              `${r.label}: ${key === "initial" ? "initial session" : "seven days"} ${pct(r[key])}; ${n(r.comparable_viewers)} eligible users`,
          );
      g.append("text")
        .attr("x", width - m.right + 12)
        .attr("y", (r) => y(r.label) + y.bandwidth() / 2 + 4)
        .style("font-size", "11px")
        .text(
          (r) => "+" + d3.format(".1f")(100 * (r.week - r.initial)) + " pp",
        );
      axText(
        s,
        (m.left + width - m.right) / 2,
        height - 5,
        "Buyers / users with an unambiguous initial session",
      );
      legend(c, [
        ["Purchase in initial session, within seven days", colors[0]],
        ["Any purchase within seven days", colors[1]],
      ]);
      const main = summary();
      if (main)
        readout(
          c,
          `${n(main.comparable_buyers - main.initial_buyers)} seven-day buyers (${pct(ratio(main.comparable_buyers - main.initial_buyers, main.comparable_buyers))}) have no recorded purchase in their initial session. ${n(main.viewers - main.comparable_viewers)} entries are excluded here because their initial session is missing or ambiguous.`,
        );
      caveat(
        c,
        "The initial session is the ID attached to the first observed view, not a new inactivity-based session definition. The same ID can span days; the sensitivity view checks this. A buyer is “missed” only if they have no purchase in that ID during the seven-day window. This is not a causal effect of returning.",
      );
      table(c, data, [
        ["label", "First-view cohort"],
        ...basics,
        ["initial", "Initial-session incidence", pct],
        ["week", "Seven-day incidence", pct],
        ["additional", "Buyers outside the initial session only"],
        ["missed", "Share of seven-day buyers missed", pct],
      ]);
    },
    { scope, wide: true },
  );

  add(
    "journeys",
    "v35",
    "Recorded sessions through the first purchase",
    "How many distinct session IDs appear between the first view and the first purchase?",
    "Distinct nonmissing session IDs observed from entry through the first purchase timestamp, among seven-day buyers.",
    "Inspect how often observed buying journeys involve more than one session ID.",
    "Ordered categorical bars show shares of buyers with complete recorded session IDs; the last group retains the tail.",
    (c) => {
      const coverage = selected("visitCoverage")[0];
      if (!coverage || !coverage.included) {
        empty(
          c,
          "No seven-day buyers with complete session IDs in this selection.",
        );
        return;
      }
      const bins = selected("visits");
      const data = ["1", "2", "3", "4–5", "6–10", "11+"]
        .map((label, bin) => ({
          label,
          n: bins.find((r) => r.bin === bin)?.n || 0,
        }))
        .map((r) => ({ ...r, share: r.n / coverage.included }));
      bars(
        c,
        data.map((r) => ({
          label: r.label + (r.label === "1" ? " session ID" : " session IDs"),
          value: r.share,
        })),
        "Share of seven-day buyers with complete session IDs",
        { formatValue: pct },
      );
      readout(
        c,
        `${n(coverage.included)} of ${n(coverage.buyers)} seven-day buyers are represented. ${n(coverage.missing_ids)} journeys contain a missing session ID before or at purchase and are excluded from this distribution.`,
      );
      caveat(
        c,
        "These are recorded IDs, not verified separate visits. Timestamp-tied IDs are all counted, and long-lived IDs can combine visits. The count includes the purchase session and uses only events in the selected category, or every category when All is selected.",
      );
      table(c, data, [
        ["label", "Distinct recorded session IDs"],
        ["n", "Buyers"],
        ["share", "Share of included buyers", pct],
      ]);
    },
    { scope, wide: true },
  );

  add(
    "journeys",
    "v36",
    "What comes next in a recorded journey?",
    "Do sequences follow view-cart-purchase, or contain repeated states and returns to viewing?",
    "Adjacent timestamp states from first view until first purchase or the seven-day boundary. Multiple event types at one timestamp form a Simultaneous state.",
    "Discover frequent transitions and loops without forcing the data into a linear funnel.",
    "A transition matrix maps current state to next state. Toggle row-normalized shares and raw counts; empty rows do not imply zero likelihood.",
    (c) => {
      controls(
        c,
        "Transition matrix measure",
        [
          ["share", "Share of outgoing transitions in each row"],
          ["count", "Number of recorded transitions"],
        ],
        state.journeyTransitions,
        (v) => choose("journeyTransitions", v),
      );
      const stored = selected("transitions");
      if (!stored.length) {
        empty(c);
        return;
      }
      const ordering = [
        "View",
        "Cart",
        "Purchase",
        "Simultaneous",
        "Other",
        "End",
      ];
      const rowNames = ordering.filter((k) =>
        stored.some((r) => r.state === k),
      );
      const columns = ordering.filter((k) =>
        stored.some((r) => r.next_state === k),
      );
      const totals = d3.rollup(
        stored,
        (items) => d3.sum(items, (r) => r.n),
        (r) => r.state,
      );
      const data = rowNames.flatMap((row) =>
        columns.map((col) => {
          const count =
            stored.find((r) => r.state === row && r.next_state === col)?.n || 0;
          return {
            row,
            col,
            n: count,
            outgoing: totals.get(row),
            share: ratio(count, totals.get(row)),
            value:
              state.journeyTransitions === "share"
                ? ratio(count, totals.get(row))
                : count,
          };
        }),
      );
      heat(c, data, rowNames, columns, {
        percent: state.journeyTransitions === "share",
        max: state.journeyTransitions === "share" ? 1 : null,
        minimumWidth: 650,
        labelCells: true,
        xLabel: "Next recorded state (rows = current state)",
      });
      caveat(
        c,
        "Every adjacent timestamp pair contributes, so active users contribute more transitions. Repeated states are retained. Purchase to End is forced by the stopping rule. “End” marks the sequence ending after its last included timestamp, not proof of leaving the store. Same-second event types are grouped rather than arbitrarily ordered; a row share is not a user-level conversion probability.",
      );
      table(c, data, [
        ["row", "Current state"],
        ["col", "Next state"],
        ["n", "Transitions"],
        ["outgoing", "All outgoing transitions from this state"],
        ["share", "Row share", pct],
      ]);
    },
    { scope, wide: true },
  );

  add(
    "journeys",
    "v37",
    "Viewed price and later purchase of that product",
    "Within a category, do first-viewed products in different price ranges have different seven-day purchase rates?",
    "First-view users with one unambiguous product and finite nonnegative price at entry; outcome is purchase of that exact product within seven days.",
    "Explore the association between an observed exposure price and subsequent recorded purchase.",
    "Price-range bars compare purchase proportions with explicit counts. Gray bars flag groups with fewer than 100 eligible exposures.",
    (c) => {
      const source = selected("prices"),
        main = summary();
      if (!main || !source.length) {
        empty(
          c,
          "No unambiguous first-product price exposures in this selection.",
        );
        return;
      }
      const data = J.meta.priceLabels.map((label, bin) => {
        const r = source.find((r) => r.bin === bin);
        return {
          label,
          viewers: r?.viewers || 0,
          buyers: r?.buyers || 0,
          rate: r ? ratio(r.buyers, r.viewers) : null,
        };
      });
      bars(
        c,
        data
          .filter((r) => r.viewers > 0)
          .map((r) => ({
            label: r.label,
            value: r.rate,
            color: r.viewers < 100 ? "#79848a" : colors[0],
          })),
        "Same-product buyers / first-product exposures",
        { formatValue: pct },
      );
      readout(
        c,
        `${n(main.price_eligible)} of ${n(main.viewers)} eligible entries have one identifiable first product and price. Price comes from the entry view, not from a purchase event. Same-second ordering remains unresolved. Units follow the recorded price field.`,
      );
      caveat(
        c,
        "Filter to a category before comparing prices; All mixes very different products. The outcome follows the product ID even if its later category label changes. Different product mix, user intent and recording can explain associations; this does not estimate the effect of raising or lowering a price. Gray groups have fewer than 100 exposures.",
      );
      table(c, data, [
        ["label", "First-view recorded price range"],
        ["viewers", "Eligible first-product exposures"],
        ["buyers", "Users purchasing that same product within seven days"],
        ["rate", "Observed same-product purchase rate", pct],
      ]);
    },
    { scope, wide: true },
  );

  add(
    "journeys",
    "v38",
    "Do the conclusions survive the recording checks?",
    "How do the results change when we restrict the original cohort using explicit data-quality rules?",
    "The same fixed-window journey records, restricted to nested or overlapping quality subsets; each row reports its own denominator.",
    "Assess sensitivity to missing entry labels, unstable product labels, unusual recording dates and long-lived session IDs.",
    "Aligned bars compare one selected measure in a fixed variant order. Counts and exclusions remain visible in the accompanying table.",
    (c) => {
      controls(
        c,
        "Sensitivity outcome",
        [
          ["reach", "Seven-day purchase reach"],
          ["median", "Median hours among seven-day buyers"],
          ["missed", "Share of seven-day buyers missed by the initial session"],
        ],
        state.journeySensitivity,
        (v) => choose("journeySensitivity", v),
      );
      const shortNames = {
        baseline: "All eligible entries",
        known: "Known entry labels",
        stable: "Stable entry product",
        recording: "No flagged dates",
        sessions: "Initial session at most 24h",
        combined: "All checks together",
      };
      const base = summary();
      if (!base) {
        empty(c);
        return;
      }
      const source = selected("sensitivity");
      const data = J.meta.variants.map((v) => {
        const r = source.find((r) => r.variant === v.id);
        return {
          ...r,
          variant: v.id,
          label: v.label,
          short: shortNames[v.id],
          viewers: r?.viewers || 0,
          buyers: r?.buyers || 0,
          excluded: base.viewers - (r?.viewers || 0),
          reach: r ? ratio(r.buyers, r.viewers) : null,
          median: r?.median_hours ?? null,
          missed: r
            ? ratio(r.comparable_buyers - r.initial_buyers, r.comparable_buyers)
            : null,
        };
      });
      const metric = state.journeySensitivity;
      bars(
        c,
        data
          .filter((r) => r[metric] !== null)
          .map((r) => ({
            label: r.short,
            value: r[metric],
            color: r.variant === "baseline" ? colors[1] : colors[0],
          })),
        metric === "median"
          ? "Median elapsed hours among buyers"
          : metric === "reach"
            ? "Seven-day buyers / eligible users"
            : "Missed buyers / comparable seven-day buyers",
        { formatValue: metric === "median" ? dec : pct },
      );
      const combined = data.find((r) => r.variant === "combined");
      readout(
        c,
        `Baseline: ${n(base.viewers)} eligible users. All checks together retain ${n(combined.viewers)} (${pct(ratio(combined.viewers, base.viewers))}). Differences describe changed subsets; they do not measure a corrected causal effect.`,
      );
      caveat(
        c,
        "Known labels require category and brand at entry. Stable entry product additionally requires one first product with at most one known category code and brand across all files. The session check requires an unambiguous initial ID whose full observed span is at most 24 hours. The combined row applies every check. Entries and outcomes are never re-anchored after filtering.",
      );
      caveat(
        c,
        `Flagged dates: ${J.meta.flaggedDates.map((r) => r.date).join(", ")}. The rule is at least 100,000 daily views with fewer than 0.01% as many purchase events. Any seven-day window touching those dates is excluded in that variant. These are diagnostic flags, not confirmed outages.`,
      );
      table(c, data, [
        ["label", "Inclusion rule"],
        ["viewers", "Eligible users retained"],
        ["excluded", "Excluded from baseline"],
        ["buyers", "Seven-day buyers"],
        ["reach", "Seven-day purchase reach", pct],
        ["median", "Median hours among buyers", dec],
        ["comparable_viewers", "Users with unambiguous initial session"],
        [
          "comparable_buyers",
          "Seven-day buyers with unambiguous initial session",
        ],
        ["initial_buyers", "Initial-session buyers"],
        ["missed", "Share of comparable buyers missed", pct],
      ]);
    },
    { scope, wide: true },
  );
};
