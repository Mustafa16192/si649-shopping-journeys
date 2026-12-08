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
    for rule in basket["candidates"]:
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
        sections.append(f"""<section><h2>{a.split(".")[-1].capitalize()} and {b.split(".")[-1]}</h2>
        <p>{status}. A = <code>{a}</code>. B = <code>{b}</code>.</p>
        <div tabindex="0" role="region" aria-label="Scrollable results for {a} and {b}"><table>
        <thead><tr>{"".join('<th scope="col">' + s + "</th>" for s in ["Period", "Sessions", "With A", "With B", "With both", "Support", "B given A", "B overall", "Lift"])}</tr></thead>
        <tbody>{"".join(rows)}</tbody></table></div></section>""")
    output.write_text(f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>What sells together? | Shopping journeys</title>
<style>body{{font:1.05rem/1.55 system-ui;color:#18352e;background:#fcfbf7;max-width:68rem;margin:auto;padding:2rem 4vw}}
h1,h2{{font-family:Georgia,serif;line-height:1.15}}h1{{font-size:clamp(2rem,6vw,3.5rem)}}p{{max-width:75ch}}
a{{color:#105d50}}section{{border-top:1px solid #aabdb3;margin-top:2rem}}section div{{overflow:auto}}
table{{border-collapse:collapse;font-size:.92rem;font-variant-numeric:tabular-nums;width:100%}}
th,td{{text-align:right;padding:.5rem;border-bottom:1px solid #ced8d0}}th:first-child{{text-align:left}}
code{{overflow-wrap:anywhere}}</style><main><nav><a href="index.html">Exploratory atlas</a> · <a href="../index.html">Article</a></nav>
<h1>What sells together?</h1><p>Across {profile["baskets"]:,} purchase sessions, {profile["multi_sku"]:,} contained two or more distinct products.
Of {len(sections)} category pairs frequent enough to study, {len(basket["rules"])} met the replication criteria.</p>
<p>One basket groups purchases by recorded shopper and session, dated by its first purchase. Repeated product IDs count once.
An ambiguous product label contributes no category. Single-product and unlabeled sessions count toward the baseline.
A session can include multiple checkouts.</p>
<p>Pair-only Apriori retains categories occurring in at least 500 discovery sessions, then retains pairs occurring together at least 500 times.
We counted those pairs independently in March and April. Replication requires at least 100 joint sessions and lift of 1.5 or higher in each check,
including discovery and both holdout months restricted to sessions with at most 30 minutes between first and last purchase.</p>
<p>Support is the share of sessions containing both categories. “B given A” is the share of A sessions containing B.
Lift divides that percentage by B’s ordinary purchase-session frequency. The letters specify the denominator. Both items can be bought at the same time.
A recurring association can motivate a merchandising test. Compatibility and shopper intent require separate evidence.</p>
{"".join(sections)}<p><a href="../data/store.json">Download the aggregate data</a></p></main></html>""")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT.parent / "data/store.json")
    parser.add_argument("--output", type=Path, default=ROOT / "baskets.html")
    args = parser.parse_args()
    render(json.loads(args.data.read_text())["basket"], args.output)
