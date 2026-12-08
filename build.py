"""Render a self-contained default reading state and hydrate it with app.js."""
import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent


def render(root=ROOT):
    files = {"departmentPrices":"department_prices.json","prices":"price_followthrough.json","sales":"sales.json","journey":"full_flow.json","pairs":"product_pairs.json","outcomes":"session_outcomes.json","brandPairs":"brand_pairs.json"}
    bundle = {key:json.loads((root/"data"/file).read_text()) for key,file in files.items()}
    summary = json.loads((root/"eda/data/eda.json").read_text())["summary"]
    bundle["audience"] = [{key:r[key] for key in ("category","users","buyers")} for r in summary if r["period"] == "All" and r["category"] != "All"]
    curves = json.loads((root/"eda/data/journeys.json").read_text())["curves"]
    bundle["timing"] = [r for r in curves if r["period"] == "All"]
    values = {"DATA": json.dumps(bundle, separators=(",", ":"), allow_nan=False).replace("<", r"\u003c")}
    for key,file in {"COMPONENT_STYLE":"chart-components.css","CONTROL_VERSION":"assets/viz-controls.js","STYLE_VERSION":"styles.css","APP_VERSION":"app.js","TREE_STYLE_VERSION":"journey_tree.css","TREE_VERSION":"journey_tree_data.js","FLOW_VERSION":"journey_flow.js","PAIR_VERSION":"product_pairs.js","BRAND_VERSION":"brand_pairs.js"}.items():
        values[key] = hashlib.sha256((root/file).read_bytes()).hexdigest()[:12]
    for name in ("price_chart", "audience_chart", "department_prices"):
        for ext,key in (("js","JS"),("css","STYLE")):
            values[name.upper()+"_"+key] = hashlib.sha256((root/(name+"."+ext)).read_bytes()).hexdigest()[:12]
    html = re.sub(r"__([A-Z_]+)__", lambda match: str(values[match.group(1)]), (root / "template.html").read_text())
    with NamedTemporaryFile("w", suffix=".html", dir=root, encoding="utf-8") as temp:
        temp.write(html)
        temp.flush()
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            page.add_init_script("window.prerenderCharts = true")
            page.goto(Path(temp.name).as_uri())
            page.wait_for_selector('html[data-ready="true"]')
            # Freeze the offline tree at its minimum width so its SVG links and HTML
            # cards stay aligned even when the reader opens it without JavaScript.
            page.evaluate("""async () => {
                document.querySelector('.jt-canvas').style.width = '960px';
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                for (const select of document.querySelectorAll('select'))
                    for (const option of select.options) option.toggleAttribute('selected', option.selected);
                document.querySelectorAll('button,select').forEach(el => el.disabled = true);
                delete document.documentElement.dataset.ready;
            }""")
            result = page.content()
            browser.close()
    (root / "index.html").write_text(result + "\n")


if __name__ == "__main__":
    render()
