"""Render a self-contained default reading state and hydrate it with app.js."""
import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent


def render(root=ROOT):
    files = {"departmentPrices":"department_prices.json","sales":"sales.json","journey":"full_flow.json"}
    bundle = {key:json.loads((root/"data"/file).read_text()) for key,file in files.items()}
    values = {"DATA": json.dumps(bundle, separators=(",", ":"), allow_nan=False).replace("<", r"\u003c")}
    for key,file in {"COMPONENT_STYLE":"chart-components.css","CONTROL_VERSION":"assets/viz-controls.js","STYLE_VERSION":"styles.css","APP_VERSION":"app.js","TREE_STYLE_VERSION":"journey_tree.css","TREE_VERSION":"journey_tree_data.js","FLOW_VERSION":"journey_flow.js"}.items():
        values[key] = hashlib.sha256((root/file).read_bytes()).hexdigest()[:12]
    for ext,key in (("js","JS"),("css","STYLE")):
        values["DEPARTMENT_PRICES_"+key] = hashlib.sha256((root/("department_prices."+ext)).read_bytes()).hexdigest()[:12]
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
                document.querySelectorAll('button,select,input[type=checkbox]').forEach(el => el.disabled = true);
                delete document.documentElement.dataset.ready;
            }""")
            result = page.content()
            browser.close()
    (root / "index.html").write_text(result + "\n")


if __name__ == "__main__":
    render()
