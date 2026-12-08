// Each point is buyers / shoppers in one recorded price band.
window.renderPriceChart = function renderPriceChart(rows) {
  const host = document.getElementById('price-chart');
  if (!host) return;
  host.priceObserver?.disconnect();
  host.replaceChildren();

  const categories = new Map();
  const bands = ['0–<50', '50–<100', '100–<250', '250–<500', '500–<1,000', '1,000+'];
  const number = new Intl.NumberFormat('en-US');
  const compact = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1});
  const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 2});
  const humanize = value => value.split('.').map(part => part.replace(/[_-]/g, ' ')
    .replace(/^./, letter => letter.toUpperCase())).join(' › ');
  for (const {category, band, shoppers, buyers} of rows) {
    if (typeof category !== 'string' || !Number.isInteger(band) || band < 0 || band >= bands.length ||
        !Number.isSafeInteger(shoppers) || !Number.isSafeInteger(buyers) || buyers < 0 || shoppers < buyers) {
      throw new Error('Invalid category price-band record.');
    }
    if (!categories.has(category)) categories.set(category, Array(bands.length).fill(null));
    const entries = categories.get(category);
    const previous = entries[band];
    entries[band] = {shoppers: shoppers + (previous?.shoppers || 0), buyers: buyers + (previous?.buyers || 0)};
  }

  function add(parent, tag, text, cls) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (cls) element.className = cls;
    parent.append(element);
    return element;
  }
  function svg(parent, tag, attrs, text) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  }
  if (!categories.size) {
    add(host, 'p', 'No category price records are available.');
    return;
  }
  const toolbar = add(host, 'div', undefined, 'pc-toolbar');
  const label = add(toolbar, 'label', 'Product subcategory');
  label.htmlFor = 'price-category';
  const selector = add(label, 'select');
  selector.id = 'price-category';
  const keys = [...categories.keys()].sort((a,b) => humanize(a).localeCompare(humanize(b)));
  for (const key of keys) selector.add(new Option(humanize(key), key));
  selector.value = categories.has('electronics.smartphone') ? 'electronics.smartphone' : keys[0];
  const legend = add(toolbar, 'span', undefined, 'pc-legend');
  const scroll = add(host, 'div', undefined, 'pc-scroll');
  const chart = svg(scroll,'svg',{class:'pc-chart',role:'group','aria-label':'Purchase rate by recorded price band'});
  const detail = add(host,'p',undefined,'pc-detail');
  detail.id = 'price-detail';
  detail.setAttribute('aria-live','polite');
  const disclosure = add(host,'details');
  add(disclosure,'summary','Exact shoppers, buyers and purchase rates');
  const table = add(add(disclosure,'div',undefined,'pc-table-wrap'),'table');
  table.id = 'price-table';
  const caption = add(table,'caption');
  const header = add(add(table,'thead'),'tr');
  ['Price band','Shoppers','Buyers','Purchase rate'].forEach(text => add(header,'th',text).scope = 'col');
  const body = add(table,'tbody');

  let currentBand;
  let currentWidth;
  function draw(reset = false) {
    const width = scroll.clientWidth;
    if (!width) { currentWidth = 0; return; }
    currentWidth = width;
    const narrow = width < 540;
    const focusedBand = chart.contains(document.activeElement) ? document.activeElement.dataset.band : undefined;
    const left = narrow ? 94 : 52, right = width - (narrow ? 19 : 12);
    const top = narrow ? 54 : 30, bottom = narrow ? 330 : 186;
    const height = narrow ? bottom + 4 : 288;
    chart.setAttribute('viewBox','0 0 '+width+' '+height);
    chart.replaceChildren();
    body.replaceChildren();
    const group = selector.value;
    const entries = categories.get(group);
    const totals = entries.reduce((sum,row) => {
      if (row) { sum.shoppers += row.shoppers; sum.buyers += row.buyers; }
      return sum;
    }, {shoppers:0, buyers:0});
    const average = totals.shoppers ? totals.buyers / totals.shoppers : null;
    legend.textContent = average === null ? 'Category rate unavailable' : 'Category purchase rate: '+percent.format(average);
    caption.textContent = humanize(group)+' · Recorded price bands';
    const rates = entries.map(row => row?.shoppers ? row.buyers / row.shoppers : null);
    const max = Math.max(0,...rates.filter(v => v !== null));
    const limit = [0.005,0.01,0.02,0.05,0.1,0.2,0.4,0.6,0.8,1].find(v => v >= max);
    const y = rate => bottom - rate / limit * (bottom-top);
    const spacing = (right-left)/bands.length;
    const x = i => left + (i+0.5)*spacing;
    const rateX = rate => left + rate / limit * (right - left);
    const rowHeight = (bottom - top) / bands.length;
    svg(chart,'text',{x:left,y:16,class:'pc-axis-title'},'Purchase rate');
    const ticks = narrow ? 2 : 4;
    for (let t=0;t<=ticks;t++) {
      const rate = limit*t/ticks;
      if (narrow) {
        svg(chart,'line',{x1:rateX(rate),x2:rateX(rate),y1:top,y2:bottom,class:'pc-grid'});
        svg(chart,'text',{x:rateX(rate),y:top-10,'text-anchor':'middle',class:'pc-tick'},percent.format(rate));
      } else {
        svg(chart,'line',{x1:left,x2:right,y1:y(rate),y2:y(rate),class:'pc-grid'});
        svg(chart,'text',{x:left-8,y:y(rate)+4,'text-anchor':'end',class:'pc-tick'},percent.format(rate));
      }
    }
    if (average !== null) {
      const line = narrow ? {x1:rateX(average),x2:rateX(average),y1:top,y2:bottom} :
        {x1:left,x2:right,y1:y(average),y2:y(average)};
      svg(chart,'line',{...line,class:'pc-average'});
    }
    if (narrow) svg(chart,'text',{x:4,y:top-10,class:'pc-axis-title'},'Price band');
    else svg(chart,'text',{x:(left+right)/2,y:280,'text-anchor':'middle',class:'pc-axis-title'},'Product price (recorded units)');
    const bandButtons = [];
    const descriptions = [];
    function selectBand(index) {
      currentBand = index;
      bandButtons.forEach((button,i) => button.setAttribute('aria-pressed',String(i === index)));
      detail.textContent = descriptions[index];
    }
    entries.forEach((row,i) => {
      const rate = rates[i];
      const description = !row ? 'No record for this price band.' : !row.shoppers ?
        '0 shoppers and 0 buyers. A purchase rate cannot be calculated.' :
        number.format(row.buyers)+' of '+number.format(row.shoppers)+' shoppers bought ('+percent.format(rate)+').';
      const sentence = humanize(group)+' · '+bands[i]+': '+description;
      descriptions.push(sentence);
      const button = svg(chart,'g',{class:'pc-band','data-band':i,role:'button',tabindex:0,'aria-label':sentence});
      bandButtons.push(button);
      svg(button,'title',{},sentence);
      const rowY = top+(i+0.5)*rowHeight;
      const hit = narrow ? {x:1,y:rowY-rowHeight/2+1,width:width-2,height:rowHeight-2} :
        {x:x(i)-spacing/2+2,y:top-7,width:spacing-4,height:bottom-top+74};
      svg(button,'rect',{...hit,rx:4,class:'pc-hit'});
      if (rate !== null) {
        const cx = narrow ? rateX(rate) : x(i);
        const cy = narrow ? rowY : y(rate);
        svg(button,'circle',{cx,cy,r:5.5,class:'pc-dot'});
        const labelLeft = narrow && cx > (left+right)/2;
        svg(button,'text',{x:narrow ? cx+(labelLeft ? -9 : 9) : cx,y:narrow ? cy+4 : cy-11,
          'text-anchor':narrow ? (labelLeft ? 'end' : 'start') : 'middle',class:'pc-point-label'},
          (100*rate).toFixed(1)+'%');
      } else {
        svg(button,'text',{x:narrow ? (left+right)/2 : x(i),y:narrow ? rowY+4 : (top+bottom)/2,
          'text-anchor':'middle',class:'pc-missing'},row ? 'No shoppers' : 'No record');
      }
      const labelPosition = narrow ? {x:4,'text-anchor':'start'} : {x:x(i),'text-anchor':'middle'};
      svg(button,'text',{...labelPosition,y:narrow ? rowY-2 : bottom+20,class:'pc-band-label'},bands[i]);
      svg(button,'text',{...labelPosition,y:narrow ? rowY+14 : bottom+41,class:'pc-tick'},row ? compact.format(row.shoppers)+' shoppers' : 'No count');
      button.addEventListener('focus',() => selectBand(i));
      button.addEventListener('click',() => selectBand(i));
      button.addEventListener('keydown',event => {
        if (['Enter',' '].includes(event.key)) {
          event.preventDefault(); selectBand(i);
        } else if ((narrow ? ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'] : ['ArrowLeft','ArrowRight']).includes(event.key)) {
          event.preventDefault();
          bandButtons[Math.max(0,Math.min(5,i+(['ArrowRight','ArrowDown'].includes(event.key)?1:-1)))].focus();
        }
      });
      const tr = add(body,'tr');
      add(tr,'th',bands[i]).scope = 'row';
      for (const value of [row ? number.format(row.shoppers) : 'No record',row ? number.format(row.buyers) : 'No record',
        rate === null ? 'Unavailable' : percent.format(rate)]) add(tr,'td',value);
    });
    if (reset || currentBand === undefined) {
      currentBand = entries.reduce((best,row,i) => (row?.shoppers ?? -1) > (entries[best]?.shoppers ?? -1) ? i : best,0);
    }
    selectBand(currentBand);
    if (focusedBand !== undefined) bandButtons[Number(focusedBand)].focus({preventScroll:true});
  }
  selector.addEventListener('change',() => draw(true));
  const observer = new ResizeObserver(() => {
    if (scroll.clientWidth !== currentWidth) draw();
  });
  host.priceObserver = observer;
  observer.observe(scroll);
  draw(true);
};
