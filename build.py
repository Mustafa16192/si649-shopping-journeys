"""Render a self-contained default reading state and hydrate it with app.js."""
import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent


def render(root=ROOT):
    bundle = json.loads((root / "data/store.json").read_text())
    bundle["sales"] = json.loads((root / "data/sales.json").read_text())
    values = {"DATA": json.dumps(bundle, separators=(",", ":"), allow_nan=False),
              "STYLE_VERSION": hashlib.sha256((root / "styles.css").read_bytes()).hexdigest()[:12],
              "APP_VERSION": hashlib.sha256((root / "app.js").read_bytes()).hexdigest()[:12]}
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
