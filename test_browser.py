"""Exercise the actual article with JavaScript on and off, locally or anonymously online."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
CATS = ["furniture", "electronics"]
PATHS = ["Viewed carted item", "Purchase", "Viewed another item", "Cart again", "No later event", "Tied actions"]


def check(url, screenshots):
    data = json.loads((ROOT / "data/aggregates.json").read_text())
    lookup = {(r["category"], r["period"], r["path"]): r for r in data["rows"]}
    months = sorted({r["period"] for r in data["rows"] if r["period"] != "All"})
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda request: errors.append(request.url))
        page.goto(url, wait_until="networkidle")
        page.wait_for_selector('html[data-ready="true"]')
        assert page.locator("figure .figure-num").all_text_contents() == [f"Figure {i}" for i in range(1, 5)]
        assert page.locator('select[data-pair="1"]').count() == 1
        assert "13 of 13 departments" in page.locator(".opening-stat").inner_text()
        assert page.locator("#hero-dots .on").count() == 13
        page.locator("#action-detail summary").click()
        assert page.locator("#action-0 .share-0").inner_text() == "54.9%"
        assert "127,172" in page.locator("#branch-readout").inner_text()
        assert "25,462" in page.locator("#counts").inner_text()
        categories = {r["category"] for r in data["coverage"]}
        for control in page.locator("select[data-pair]").all():
            assert set(control.locator("option").evaluate_all("els=>els.map(e=>e.value)")) == categories
        ranking = page.locator("#department-ranking .ranking-row")
        assert ranking.count() == len(categories)
        assert page.locator("#all-departments").get_attribute("open") is not None
        assert ranking.first.inner_text().split() == ["Construction", "390,524"]
        ranking.first.click()
        assert page.locator("#department").input_value() == "construction"
        page.select_option('#flow-figure select[data-pair="1"]', 'Unknown')
        assert "Missing category" in page.locator("#action-key").inner_text()
        assert "Construction" in page.locator("#outcome-scope").inner_text()
        # Both plotted positions and printed rates must follow the visible department pair.
        page.select_option("#department", "accessories")
        page.select_option('#flow-figure select[data-pair="1"]', "medicine")
        for month in ["All", *months]:
            page.select_option("#entry", month)
            for i, path in enumerate(PATHS):
                button = page.locator(f"#action-{i}")
                points = button.locator(".action-point").evaluate_all("els => els.map(el => parseFloat(el.style.left))")
                labels = button.locator("strong").all_text_contents()
                for j, cat in enumerate(["accessories", "medicine"]):
                    rate = 100 * lookup.get((cat, month, path), {"n": 0})["n"] / lookup[cat, month, "All"]["n"]
                    assert abs(points[j] - rate) < 0.0001 and labels[j] == f"{rate:.1f}%"
        page.select_option("#entry", "All")
        page.click("#action-1")
        assert "1.8 percentage points more common in Medicine" in page.locator("#selected-gap").inner_text()
        page.select_option("#department", "construction")
        page.select_option('#flow-figure select[data-pair="1"]', "Unknown")
        assert "Construction" in page.locator("#intro-scope").inner_text()
        page.select_option("#priority-dept", "Unknown")
        assert page.locator('#flow-figure select[data-pair="1"]').input_value() == "construction"
        page.reload(wait_until="networkidle")
        page.wait_for_selector('html[data-ready="true"]')
        priority = page.locator("#priority-chart tbody tr")
        assert priority.first.locator("a").inner_text() == "Viewed the carted item"
        assert "83,541" in priority.first.inner_text()
        assert "71.2%" in page.locator("#priority-readout").inner_text()
        assert priority.count() == page.locator("#priority-chart .priority-track").count() == 6
        assert "by definition" in priority.filter(has_text="No later event").inner_text()
        page.select_option("#priority-dept", "electronics")
        page.select_option("#priority-month", "2019-12")
        priority.filter(has_text="Viewed another item").locator("a").click()
        assert page.locator("#outcome-month").input_value() == "2019-12"
        assert page.locator("#outcome-action").input_value() == "Viewed another item"
        assert page.locator("#department").input_value() == "electronics"
        page.goto(url, wait_until="networkidle")
        page.wait_for_selector('html[data-ready="true"]')
        if screenshots:
            screenshots.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=str(screenshots / "opening.png"))
            for id_, name in [("funnel-figure", "funnel"), ("flow-figure", "flow"), ("outcome-figure", "outcome")]:
                page.locator("#" + id_).screenshot(path=str(screenshots / (name + ".png")))
        assert page.locator(".trend-point").count() == 14
        assert page.locator("#trend-lines .trend-stroke").count() == 2
        page.locator('.trend-point[title^="Electronics · Dec"]').click()
        assert page.locator("#department").input_value() == "electronics"
        assert page.locator("#outcome-month").input_value() == "2019-12"
        page.select_option("#department", "furniture")
        page.select_option("#entry", "All")
        page.locator("#action-detail summary").click()
        assert page.locator("#time").count() == 0
        for figure in ("#research-priority", "#flow-figure"):
            assert "their order is unknown" in page.locator(figure).inner_text()
        assert "another cart addition anywhere in the store" in page.locator("#flow-figure").inner_text()
        assert page.locator("#intro-chart .bar-label").all_inner_texts() == ["1,000", "69", "30"]
        assert page.locator("#months-detail").get_attribute("open") is None
        page.locator("#months-detail summary").click()
        assert "67.6%" in page.locator('[data-month="2019-11"] .coverage-note').inner_text()
        page.locator('[data-month="2019-11"]').click()
        assert page.locator("#outcome-month").input_value() == "2019-11"
        assert page.locator("#action-0 .share-0").inner_text() == "60.7%"
        page.locator('[data-month="2019-12"]').press("Enter")
        assert "55.7%" in page.locator("#branch-readout").inner_text()
        assert page.locator("#action-0 .share-0").inner_text() == "56.0%"
        if screenshots:
            page.locator("#months-detail").screenshot(path=str(screenshots / "months.png"))
        page.locator("#months-detail summary").click()
        for i, path in enumerate(PATHS):
            page.click(f"#action-{i}")
            assert page.locator("#outcome-action").input_value() == path
        check_trees = page.evaluate("""() => {
          const select = (id, value) => {
            const control = document.getElementById(id);
            control.value = value;
            control.dispatchEvent(new Event('change'));
          };
          const options = id => Array.from(document.getElementById(id).options, o => o.value);
          const trees = [];
          for (const category of options('department')) {
            select('department', category);
            for (const month of options('entry')) {
              select('entry', month);
              for (const path of options('outcome-action')) {
                select('outcome-action', path);
                const nodes = Array.from(document.querySelectorAll('#counts li'));
                trees.push([category, month, path, nodes.map(el=>Number(el.dataset.count)),
                  nodes[3].querySelector('small').textContent]);
              }
            }
          }
          return trees;
        }""")
        assert len(check_trees) == len(categories) * (len(months) + 1) * (len(PATHS) + 1)
        for cat, month, path, counts, label in check_trees:
            r = lookup.get((cat, month, path), {"n": 0, "buyers": 0, "same_buyers": 0})
            assert counts == [r["n"] - r["buyers"], r["buyers"], r["same_buyers"], r["buyers"] - r["same_buyers"]]
            if r["buyers"]:
                assert abs(float(label.split("%")[0]) - 100 * counts[3] / r["buyers"]) <= 0.050001
            else:
                assert "undefined" in label
        page.select_option("#department", "electronics")
        page.select_option("#entry", "All")
        page.locator("#action-0").press("Enter")
        assert "476,278" in page.locator("#branch-readout").inner_text()
        page.click("#origin")
        assert page.locator("#outcome-action").input_value() == "All"
        for width in (390, 320, 768, 1280):
            page.set_viewport_size({"width": width, "height": 850})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            if screenshots and width == 390:
                page.select_option("#department", "furniture")
                page.click("#action-0")
                page.mouse.move(0, 0)
                page.locator("#flow-figure").screenshot(path=str(screenshots / "flow-mobile.png"))
                page.evaluate("window.scrollTo(0,0)")
                page.screenshot(path=str(screenshots / "opening-mobile.png"))
        axe = ROOT / "qa/axe.min.js"
        if axe.is_file() and not url.startswith("file:"):
            page.add_script_tag(path=str(axe))
            failures = page.evaluate("""async () => (await axe.run(document, {runOnly: ['wcag2a','wcag2aa','wcag21aa']})).violations.map(v => [v.id, v.nodes.map(n=>n.target)])""")
            assert not failures, failures
        assert page.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(252, 250, 246)"
        assert not errors, errors
        plain = browser.new_context(java_script_enabled=False)
        static = plain.new_page()
        static.goto(url, wait_until="networkidle")
        assert "127,172" in static.locator("#branch-readout").text_content()
        assert "25,462" in static.locator("#counts").inner_text()
        assert static.locator("#time").count() == 0
        assert static.locator("#intro-chart .bar-label").count() == 3
        assert static.locator("#department-ranking .ranking-row").count() == 14
        assert static.locator("#actions .action-point").count() == 12
        assert static.locator("#counts .tree-node").count() == 4
        response = page.goto(page.locator(".mast a").last.evaluate("a => a.href"), wait_until="networkidle")
        assert not response or response.ok, ("Atlas HTTP status", response.status)
        page.wait_for_selector('html[data-ready="true"]')
        assert page.locator("#v01").count()
        back = page.get_by_role("link", name="Read the article", exact=False).first
        back.click()
        page.wait_for_selector("#funnel-figure")
        browser.close()
    print("Passed article controls, all 784 department/month/path outcome trees, responsive layouts, static fallbacks and atlas link.", url)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default=(ROOT / "index.html").as_uri())
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    check(args.url, args.screenshots)
