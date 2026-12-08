/* Render the aggregate brand/category pairs. The adjacent SKU figure is independent. */
window.renderBrandPairs = function renderBrandPairs(data) {
  const host = document.getElementById('brand-pairs');
  if (!host) return;

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function readable(value, fallback) {
    const words = String(value || fallback).replaceAll('_', ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  function productLabel(product) {
    const leaf = product.category?.split('.').filter(Boolean).pop();
    return readable(leaf, 'Unknown category') + ' · ' + readable(product.brand, 'Unknown brand');
  }

  const count = new Intl.NumberFormat('en-US');
  const rate = new Intl.NumberFormat('en-US', {style: 'percent', maximumSignificantDigits: 3});
  const multiple = new Intl.NumberFormat('en-US', {maximumSignificantDigits: 3});
  const style = node('style', `
    #brand-pairs .bp-controls {display:flex;flex-wrap:wrap;gap:.65rem 1.25rem;margin-bottom:1rem}
    #brand-pairs .bp-controls label {display:grid;gap:.2rem;font-size:.94rem;font-weight:650;max-width:100%}
    #brand-pairs select {max-width:100%;font:inherit;padding:.3rem}
    #brand-pairs .bp-head,#brand-pairs .bp-row {display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:.2rem 1rem;align-items:center}
    #brand-pairs .bp-head {color:#495f59;font-size:.87rem;padding:0 .65rem .3rem}
    #brand-pairs .bp-row {width:100%;background:transparent;color:inherit;text-align:left;border:0;border-top:1px solid #ced6cd;border-radius:0;padding:.55rem .65rem;font:inherit;line-height:1.25;cursor:pointer}
    #brand-pairs .bp-row[aria-expanded=true] {background:#e6efea;color:#153e35}
    #brand-pairs .bp-products {overflow-wrap:anywhere}
    #brand-pairs .bp-products span {display:inline-block;max-width:100%}
    #brand-pairs .bp-count {font-variant-numeric:tabular-nums}
    #brand-pairs .bp-meter {grid-column:1/-1;height:4px;background:#277064;display:block}
    #brand-pairs .bp-detail {border-left:3px solid #277064;padding:.6rem .8rem;margin:.25rem 0 .7rem;font-size:.96rem}
    #brand-pairs .bp-detail p {margin:.2rem 0}
    #brand-pairs .bp-path {font-size:.85rem;color:#495f59;overflow-wrap:anywhere}
    #brand-pairs .bp-more {margin-top:.6rem}
    #brand-pairs :focus-visible {outline:3px solid #974128;outline-offset:-2px}
    @media(max-width:550px){#brand-pairs .bp-products span{display:block} #brand-pairs .bp-row{gap:.25rem .5rem}}
  `);
  const controls = node('div', undefined, 'bp-controls');
  function select(label, options) {
    const wrapper = node('label', label);
    const input = node('select');
    input.setAttribute('aria-label', label);
    for (const [value, text] of options) input.add(new Option(text, value));
    wrapper.append(input);
    controls.append(wrapper);
    return input;
  }
  const category = select('Department', [['All', 'Whole store'], ...data.categories
    .filter(key => key !== 'All').map(key => [key, readable(key, 'Unknown')])]);
  const mode = select('Show', [['candidatePairs', 'Cross-sell shortlist'], ['crossPairs', 'Across categories'], ['pairs', 'All pairs']]);
  const shortlistNote = node('p', 'These cross-category pairs occur together more often than their storewide baseline predicts. Pairs with the most shared purchase sessions appear first.');
  const head = node('div', undefined, 'bp-head');
  head.append(node('strong', 'Products bought together'), node('strong', 'Shared sessions'));
  const list = node('div');
  const more = node('button', '', 'bp-more');
  more.type = 'button';
  list.id = 'bp-ranked-pairs';
  more.setAttribute('aria-controls', list.id);
  host.replaceChildren(style, controls, shortlistNote, head, list, more);
  let expanded = false;
  let selected = 0;
  let rows = [];

  function detail(pair, a, b) {
    const panel = node('div', undefined, 'bp-detail');
    panel.id = 'bp-selected-detail';
    const conditional = pair.baskets / a.baskets;
    const baseline = b.baskets / data.baskets;
    const lift = conditional / baseline;
    panel.append(
      node('strong', count.format(pair.baskets) + ' shared sessions across ' + count.format(pair.shoppers) + ' distinct shoppers'),
      node('p', 'With ' + productLabel(a) + ', ' + rate.format(conditional) + ' of ' +
        count.format(a.baskets) + ' sessions also included ' + productLabel(b) + '.'),
      node('p', 'Storewide, ' + productLabel(b) + ' appeared in ' + rate.format(baseline) +
        ' of all ' + count.format(data.baskets) + ' purchase sessions (' + count.format(b.baskets) + ' sessions). The baseline includes every purchasing session, even when a record lacks a category or brand.'),
      node('p', 'Lift: ' + multiple.format(lift) + '×. ' + (lift > 1
        ? 'This pairing could be tested as a suggestion to buyers of the first product group.'
        : 'Shared volume alone gives little reason to target this suggestion to buyers of the first product group.')),
      node('p', 'Recorded categories: ' + (a.category || 'Unknown') + ' · ' + (a.brand || 'Unknown brand') + ' + ' + (b.category || 'Unknown') + ' · ' + (b.brand || 'Unknown brand'), 'bp-path')
    );
    return panel;
  }
  function draw(focusRow = false) {
    list.replaceChildren();
    const visible = rows.slice(0, expanded ? 20 : 5);
    more.hidden = rows.length <= 5;
    more.textContent = expanded ? 'Show top 5' : 'Show top ' + Math.min(rows.length, 20);
    more.setAttribute('aria-expanded', String(expanded));
    if (!visible.length) {
      list.append(node('p', 'No qualifying pairs for this selection.'));
      return;
    }
    visible.forEach((pair, index) => {
      let a = data.products[pair.a], b = data.products[pair.b];
      if (category.value !== 'All' && a.department !== category.value && b.department === category.value) {
        [a, b] = [b, a];
      }
      const button = node('button', undefined, 'bp-row');
      button.type = 'button';
      const active = index === selected;
      button.setAttribute('aria-expanded', String(active));
      const names = node('span', undefined, 'bp-products');
      names.append(node('span', productLabel(a)), document.createTextNode(' + '), node('span', productLabel(b)));
      const bar = node('span', undefined, 'bp-meter');
      bar.style.width = (100 * pair.baskets / rows[0].baskets) + '%';
      button.append(names, node('strong', count.format(pair.baskets), 'bp-count'), bar);
      button.onclick = () => {
        if (selected === index) {
          selected = -1;
          draw();
          list.querySelectorAll('button')[index].focus({preventScroll: true});
        } else {
          selected = index;
          draw(true);
        }
      };
      list.append(button);
      if (active) {
        button.setAttribute('aria-controls', 'bp-selected-detail');
        list.append(detail(pair, a, b));
        if (focusRow) button.focus({preventScroll: true});
      }
    });
  }
  function filter() {
    shortlistNote.hidden = mode.value !== 'candidatePairs';
    rows = [...(data[mode.value]?.[category.value] || [])].sort((a, b) =>
      b.baskets - a.baskets || b.shoppers - a.shoppers);
    expanded = false;
    selected = 0;
    draw();
  }
  category.onchange = mode.onchange = filter;
  more.onclick = () => {
    expanded = !expanded;
    if (!expanded && selected >= 5) selected = 0;
    draw();
  };
  filter();
};
