/* Call after the figure body exists, passing the parsed data/product_pairs.json. */
window.renderProductPairs = function renderProductPairs(data) {
  const root = document.getElementById('product-pairs');
  if (!root) return;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  const number = new Intl.NumberFormat('en-US');
  const percent = new Intl.NumberFormat('en-US', {
    style: 'percent', maximumSignificantDigits: 3
  });
  const style = element('style', `
    #product-pairs .pp-grid {display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:1.4rem;align-items:start}
    #product-pairs .pp-row {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.35rem .8rem;
      width:100%;text-align:left;padding:.65rem;background:transparent;color:inherit;border:0;
      border-bottom:1px solid #c4d2cb;border-radius:0;font:inherit;cursor:pointer}
    #product-pairs .pp-row[aria-pressed=true] {background:#e7f1ed;color:#153e35}
    #product-pairs .pp-row:focus-visible {outline:3px solid #0c6254;outline-offset:-3px}
    #product-pairs .pp-bar {display:block;height:.35rem;background:#216557;grid-column:1/-1}
    #product-pairs .pp-detail {padding:1rem;border-left:3px solid #216557;background:#f5f6f1;color:#20352f}
    #product-pairs .pp-detail h4 {margin:0 0 .5rem} #product-pairs .pp-detail p {margin:.65rem 0}
    #product-pairs .pp-list {max-height:30rem;overflow:auto;scrollbar-gutter:stable}
    #product-pairs select {max-width:100%}
    @media(max-width:700px){#product-pairs .pp-grid{display:flex;flex-direction:column}
      #product-pairs .pp-grid>*{width:100%;box-sizing:border-box} #product-pairs .pp-detail{order:-1}}
  `);
  const selector = element('select');
  const label = element('label','Product category ');
  label.append(selector);
  for (const key of ['All', ...data.categories]) {
    selector.add(new Option(key === 'All' ? 'All categories' : key === 'Unknown' ? 'Missing category' : key[0].toUpperCase()+key.slice(1).replaceAll('_',' '),key));
  }
  const intro = element('p','Select a pair to see how often shoppers purchased the two products together. Pairs are ranked by purchasing sessions. Either product can belong to the selected category.');
  const grid = element('div',undefined,'pp-grid');
  const list = element('div',undefined,'pp-list');
  const detail = element('div',undefined,'pp-detail');
  detail.setAttribute('aria-live','polite');
  const foot = element('small',`October 2019 through April 2020. Each shopper-session counts once per pair. Up to 20 pairs per category, each purchased together by at least two distinct shoppers. Baseline includes all ${number.format(data.baskets)} purchase sessions.`);
  grid.append(list,detail);
  root.replaceChildren(style,label,intro,grid,foot);

  function productName(id) {
    const product = data.products[id];
    const brand = product.brand ? product.brand[0].toUpperCase()+product.brand.slice(1) : 'Product';
    return brand+' #'+id;
  }
  function draw() {
    const scope = selector.value;
    const pairs = data.pairs[scope] || [];
    list.replaceChildren();
    detail.replaceChildren();
    if (!pairs.length) {
      detail.textContent = 'No product pair met the two-shopper minimum in this category.';
      return;
    }
    const buttons = [];
    function select(index) {
      const pair = pairs[index];
      let {a,b} = pair;
      if (scope !== 'All' && data.products[a].department !== scope) [a,b] = [b,a];
      const conditional = pair.baskets / data.products[a].baskets;
      const baseline = data.products[b].baskets / data.baskets;
      const heading = element('h4','How often did these products sell together?');
      detail.replaceChildren(heading,
        element('p',`Of ${number.format(data.products[a].baskets)} purchase sessions containing ${productName(a)}, ${percent.format(conditional)} also contained ${productName(b)}.`),
        element('p',`Across all purchase sessions, ${percent.format(baseline)} contained ${productName(b)}.`),
        element('strong',`${number.format(pair.baskets)} shared baskets · ${number.format(pair.shoppers)} distinct shoppers`),
        element('p',[a,b].map(id=>productName(id)+' ('+(data.products[id].category || 'missing category')+')').join(' + ')),
        element('small','These are recorded category labels. The dataset has no product titles or model names.'));
      buttons.forEach((button,i) => button.setAttribute('aria-pressed',String(i === index)));
    }
    pairs.forEach((pair,index) => {
      const button = element('button',undefined,'pp-row');
      button.type = 'button';
      const count = number.format(pair.baskets);
      button.setAttribute('aria-label',`${productName(pair.a)} and ${productName(pair.b)}, ${count} shared baskets`);
      const bar = element('span',undefined,'pp-bar');
      bar.style.width = (100 * pair.baskets / pairs[0].baskets) + '%';
      button.append(element('span',productName(pair.a)+' + '+productName(pair.b)),element('strong',count),bar);
      button.addEventListener('click',() => select(index));
      buttons.push(button);
      list.append(button);
    });
    select(0);
  }
  selector.addEventListener('change',draw);
  draw();
};
