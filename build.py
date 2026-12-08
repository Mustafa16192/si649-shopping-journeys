"""Render a self-contained default reading state and hydrate it with app.js."""
import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent


def render(root=ROOT):
    files = {"sales":"sales.json","journey":"full_flow.json","pairs":"product_pairs.json"}
    bundle = {key:json.loads((root/"data"/file).read_text()) for key,file in files.items()}
    curves = json.loads((root/"eda/data/journeys.json").read_text())["curves"]
    bundle["timing"] = [r for r in curves if r["period"] == "All"]
    values = {"DATA": json.dumps(bundle, separators=(",", ":"), allow_nan=False).replace("<", r"\u003c")}
    for key,file in {"STYLE_VERSION":"styles.css","APP_VERSION":"app.js","FLOW_VERSION":"journey_flow.js","PAIR_VERSION":"product_pairs.js"}.items():
        values[key] = hashlib.sha256((root/file).read_bytes()).hexdigest()[:12]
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
                delete document.documentElement.dataset.ready;
            }""")
            result = page.content()
            browser.close()
    (root / "index.html").write_text(result + "\n")


if __name__ == "__main__":
    render()
