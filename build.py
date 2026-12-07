"""Render a self-contained default reading state and hydrate it with app.js."""
import hashlib
import json
import re
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent


def render(root=ROOT):
    bundle = json.loads((root / "data/aggregates.json").read_text())
    rows = {(r["category"], r["period"], r["path"]): r for r in bundle["rows"]}
    def share(cat, month, path):
        return 100 * rows[cat, month, path]["n"] / rows[cat, month, "All"]["n"]

    same = "Viewed carted item"
    furniture = rows["furniture", "All", same]
    total = rows["furniture", "All", "All"]["n"]
    groups = [furniture["same_buyers"], furniture["buyers"] - furniture["same_buyers"], furniture["n"] - furniture["buyers"]]
    months = sorted({r["period"] for r in bundle["rows"]} - {"All"})
    missing = json.loads((root / "eda/data/eda.json").read_text())["missingByEvent"]
    bundle["categoryLabelCoverage"] = {}
    for month in months:
        records = [r for r in missing if r["period"] == month]
        n = sum(r["n"] for r in records)
        bundle["categoryLabelCoverage"][month] = (n - sum(r["missing_category"] for r in records)) / n
    options = ['<option value="All">All seven months</option>']
    for month in months:
        label = date.fromisoformat(month + "-01").strftime("%b %Y")
        options.append(f'<option value="{month}">{label}</option>')
    values = {
        "STYLE_VERSION": hashlib.sha256((root / "styles.css").read_bytes()).hexdigest()[:12],
        "APP_VERSION": hashlib.sha256((root / "app.js").read_bytes()).hexdigest()[:12],
        "DATA": json.dumps(bundle, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c"),
        "MONTH_OPTIONS": "".join(options), "F_TOTAL": f"{total:,}", "F_REVIEW_COUNT": f"{furniture['n']:,}",
        "HERO_WHOLE": round(100 * (furniture["n"] - furniture["buyers"]) / (total - rows["furniture", "All", "All"]["buyers"])), "MEDIAN": round(furniture["median_next"] * 3600),
    }
    for key, value in zip(["SAME_WHOLE", "OTHER_WHOLE", "NONE_WHOLE"], groups):
        values[key] = round(100 * value / furniture["n"])
    for cat, short in [("furniture", "F"), ("electronics", "E")]:
        f = next(r for r in bundle["funnel"] if r["category"] == cat)
        minutes, seconds = divmod(round(f["median_purchase_seconds"]), 60)
        values["MEDIAN_" + short] = f"{minutes} minutes {seconds} seconds"
        all_carts = rows[cat, "All", "All"]
        values["ALL_" + short + "_SAME"] = f"{100 * all_carts['same_buyers'] / all_carts['n']:.1f}%"
        for month, name in [("2019-11", "NOV"), ("2019-12", "DEC")]:
            values[name + "_" + short] = f"{share(cat, month, same):.1f}%"
    html = re.sub(r"__([A-Z_]+)__", lambda match: str(values[match.group(1)]), (root / "template.html").read_text())
    with NamedTemporaryFile("w", suffix=".html", dir=root, encoding="utf-8") as temp:
        temp.write(html)
        temp.flush()
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            page.goto(Path(temp.name).as_uri())
            page.wait_for_selector('html[data-ready="true"]')
            page.evaluate("""() => {
                for (const select of document.querySelectorAll('select'))
                    for (const option of select.options) option.toggleAttribute('selected', option.selected);
                document.querySelectorAll('button,select').forEach(el => el.disabled = true);
                document.querySelectorAll("#priority-chart a").forEach(link => link.replaceWith(link.textContent));
                delete document.documentElement.dataset.ready;
            }""")
            result = page.content()
            browser.close()
    (root / "index.html").write_text(result + "\n")


if __name__ == "__main__":
    render()
