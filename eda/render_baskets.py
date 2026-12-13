"""Render every discovery-qualified association from the anonymous store export."""

import argparse
from html import escape
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def render(basket, output):
    profile = basket["profile"]
    periods = {
        "discovery": "October through February",
        "2020-03": "March",
        "2020-04": "April",
        "short-2020-03": "March, short sessions",
        "short-2020-04": "April, short sessions",
    }
    sections = []
    for i, rule in enumerate(basket["candidates"], start=1):
        a, b = escape(rule["a"]), escape(rule["b"])
        rows = []
        for key, label in periods.items():
            v = rule["periods"][key]
            rows.append(f"""<tr><th scope="row">{label}</th><td>{v["baskets"]:,}</td>
                <td>{v["antecedent"]:,}</td><td>{v["consequent"]:,}</td><td>{v["both"]:,}</td>
                <td>{v["support"]:.3%}</td><td>{v["confidence"]:.2%}</td>
                <td>{v["baseline"]:.2%}</td><td>{v["lift"]:.2f}×</td></tr>""")
        status = (
            "Met the replication criteria"
            if rule["replicated"]
            else "Below the replication criteria"
        )
        sections.append(f"""<section><span class="card-number">Pair {i}</span>
        <h2>{a.split(".")[-1].replace("_", " ").capitalize()} and {b.split(".")[-1].replace("_", " ")}</h2>
        <p>{status}. A = <code>{a}</code>. B = <code>{b}</code>.</p>
        <div tabindex="0" role="region" aria-label="Scrollable results for {a} and {b}"><table>
        <thead><tr>{"".join('<th scope="col">' + s + "</th>" for s in ["Period", "Sessions", "With A", "With B", "With both", "Support", "B given A", "B overall", "Lift"])}</tr></thead>
        <tbody>{"".join(rows)}</tbody></table></div></section>""")
    output.write_text(f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>What sells together? | Shopping journeys</title>
<link rel="icon" href="../assets/favicon.svg">
<link rel="stylesheet" href="../assets/newsreader.css">
<link rel="stylesheet" href="../assets/source-sans.css">
<link rel="stylesheet" href="../styles.css">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<a class="skip" href="#pairs">Skip to results</a>
<nav class="mast" aria-label="Article navigation">
  <a class="brand" href="../index.html">Shopping journeys</a>
  <a href="index.html">Explore the data <span aria-hidden="true">↗</span></a>
</nav>
<main class="pairs">
<header class="lead">
  <h1>What sells together?</h1>
  <p class="deck">Of {profile["baskets"]:,} purchasing sessions, {profile["multi_sku"]:,} included at least two different products.
  Of the {len(sections)} category pairs we studied, <strong>{len(basket["rules"])} met our criteria</strong> in every period we checked.</p>
  <p class="byline">Team 13 · Exploratory data analysis</p>
  <p class="article-period">One online marketplace · October 2019 to April 2020</p>
</header>
<div class="prose">
<p>Compare “B given A” with “B overall.” If the first percentage is twice the second, shoppers bought B twice as often in sessions that included A as they did across all purchasing sessions. We call that a lift of 2.</p>
<div class="methods"><details>
<summary>How we counted purchases and checked each pair</summary>
<p>One basket groups purchases by recorded shopper and session, dated by its first purchase. Repeated product IDs count once.
An ambiguous product label contributes no category. Single-product and unlabeled sessions count toward the baseline.
A session can include multiple checkouts.</p>
<p>Pair-only Apriori retains categories occurring in at least 500 discovery sessions, then retains pairs occurring together at least 500 times.
We counted those pairs independently in March and April. Replication requires at least 100 joint sessions and lift of 1.5 or higher in each check,
including discovery and both holdout months restricted to sessions with at most 30 minutes between first and last purchase.</p>
<p>Support is the share of sessions containing both categories. “B given A” is the share of A sessions containing B.
Lift divides that percentage by B’s ordinary purchase-session frequency. The letters specify the denominator. Both items can be bought at the same time.
A recurring association can motivate a merchandising test. Compatibility and shopper intent require separate evidence.</p>
</details></div></div>
<div id="pairs">{"".join(sections)}</div>
<footer class="methods"><p><a href="../data/store.json" download>Download the aggregate data</a> · <a href="index.html">Back to the exploratory charts</a></p></footer>
</main>
</body>
</html>""")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT.parent / "data/store.json")
    parser.add_argument("--output", type=Path, default=ROOT / "baskets.html")
    args = parser.parse_args()
    render(json.loads(args.data.read_text())["basket"], args.output)
