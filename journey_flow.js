// Render a fixed-layout decision tree from the filtered cohort. Coordinates are
// shared by the HTML cards and SVG links so both stay aligned on resize.
window.renderJourneyFlow = function renderJourneyFlow(data) {
  const host = document.querySelector('#journey-flow');
  if (!host) return;
  host.disposeTree?.();
  const events = new AbortController();
  const listen = (element, type, fn) => element.addEventListener(type, fn, {signal: events.signal});
  const fmt = new Intl.NumberFormat('en-US');
  const percent = fraction => (100 * fraction).toFixed(1) + '%';
  const ratio = (part, total) => total ? part / total : 0;
  const pretty = value => value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const stages = ['First view', 'First cart before purchase', 'Further cart activity', 'Seven-day outcome'];
  const labels = {view: 'First product view', sameCart: 'Carted viewed item', otherCart: 'Carted another item',
    noCart: 'No preceding cart', again: 'Carted again', noMore: 'No further cart'};
  const outcomes = ['Bought viewed item', 'Bought only other items', 'No purchase in 7 days'];
  const colors = ['#305fb1', '#9a4b1f', '#949494'];
  const nodes = new Map();
  const edges = [];
  let rootCount = 0, basis = 'parent', locked = '', preview = '', width = 0;
  host.replaceChildren();
  function el(parent, tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  function svg(parent, tag, cls, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    node.setAttribute('class', cls);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  }
  const controls = el(host, 'div', 'jt-controls filters');
  function selector(id, label, options) {
    const select = el(el(controls, 'label', '', label), 'select');
    select.id = id;
    for (const [value, text] of options) select.add(new Option(text, value));
    return select;
  }
  const unique = field => [...new Set(data.rows.map(row => row[field]))].sort();
  const category = selector('tree-category', 'First-view category', [['', 'All categories'],
    ...unique('category').map(v => [v, pretty(v)])]);
  const month = selector('tree-month', 'Month of first view', [['', 'All months'],
    ...unique('month').map(v => [v, v])]);
  const trace = selector('tree-trace', 'Trace a branch', [['', 'All journeys']]);
  const toggle = el(controls, 'div', 'jt-basis');
  toggle.setAttribute('role','group');
  toggle.setAttribute('aria-label','Show percentages of');
  el(toggle,'span','jt-basis-label','Show % of');
  const basisButtons = ['parent','all'].map((key, i) => {
    const button = el(toggle,'button','', ['Parent step','All views'][i]);
    button.type = 'button';
    button.id = 'tree-' + key;
    listen(button,'click', () => { basis = key; refresh(); });
    return button;
  });
  const subtitle = el(host,'p','jt-subtitle jt-print-summary');
  const status = el(host,'p','jt-summary');
  status.setAttribute('aria-live','polite');
  const scroll = el(host,'div','jt-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role','region');
  scroll.setAttribute('aria-label','Shopping journey decision tree. Scroll horizontally on narrow screens.');
  const canvas = el(scroll,'div','jt-canvas');
  Object.assign(canvas.style,{position:'relative',minWidth:'960px',height:'650px'});
  const headings = el(canvas,'div','jt-columns');
  Object.assign(headings.style,{position:'absolute',inset:'0 8px auto',display:'grid',
    gridTemplateColumns:'20fr 22fr 22fr 36fr',columnGap:'56px'});
  stages.forEach(title => el(headings,'span','jt-heading',title));
  const divider = el(canvas,'div','jt-divider');
  Object.assign(divider.style,{position:'absolute',top:'504px',left:'8px',right:'8px'});
  const links = svg(canvas,'svg','jt-links',{'aria-hidden':'true',width:'100%',height:650});
  Object.assign(links.style,{position:'absolute',inset:0,pointerEvents:'none'});
  const bridge = el(canvas,'span','jt-bridge','No cart step');
  Object.assign(bridge.style,{position:'absolute',top:'546px',textAlign:'center',pointerEvents:'none'});
  const notes = el(host,'details','jt-reading');
  el(notes,'summary','','How to read the journey');
  el(notes,'p','','Each shopper enters at their first recorded view of one identifiable product, with seven full days of follow-up. A second cart addition counts as “Carted again” when it occurs at a later timestamp before the first purchase. A purchase of both the viewed product and another product counts under “Bought viewed item.”');
  el(notes,'p','','“No preceding cart” includes shoppers who bought directly and those with no observed cart or purchase. Card heights are fixed. Thicker lines indicate more shoppers on a logarithmic scale. The three parts of each outcome bar always divide shoppers on that path.');
  const details = el(host,'details','jt-exact');
  el(details,'summary','','Exact shopper counts by path');
  const download = el(details,'button','jt-download','Download CSV');
  download.type = 'button';
  const table = el(el(details,'div','jt-table-wrap'),'table','jt-table');
  const header = ['First cart before purchase','Further cart activity','Seven-day outcome','Shoppers','% of path','% of all views'];
  const head = el(el(table,'thead'),'tr');
  header.forEach(text => el(head,'th','',text).scope = 'col');
  const tbody = el(table,'tbody');
  const tooltip = el(canvas,'div','jt-tooltip');
  tooltip.id = 'jt-tooltip';
  tooltip.setAttribute('role','tooltip');
  tooltip.hidden = true;
  let csvRows = [];
  function add(id,parent,col,y,label,isOutcome = false) {
    const card = el(canvas,'button','jt-card jt-node' + (isOutcome ? ' jt-outcome' : ''));
    card.type = 'button';
    card.dataset.node = id;
    const ancestor = nodes.get(parent);
    const path = ancestor ? [...ancestor.path,id] : [id];
    const name = path.filter(k => k !== 'view').map(k => nodes.get(k)?.label || label).join(' → ') || label;
    const color = id === 'view' ? '#214686' : colors[['sameCart','otherCart','noCart'].indexOf(path[1])];
    card.style.setProperty('--jt-accent',color);
    const height = isOutcome ? 108 : 80;
    Object.assign(card.style,{position:'absolute',boxSizing:'border-box',top:(y-height/2)+'px',height:height+'px'});
    const model = {id,parent,col,y,label,card,path,name,color,isOutcome,children:[],lines:[]};
    nodes.set(id,model);
    if (ancestor) ancestor.children.push(id);
    if (isOutcome) {
      model.rate = el(card,'span','jt-rate');
      const bar = el(card,'span','jt-bar jt-split');
      bar.setAttribute('aria-hidden','true');
      model.segments = colors.map(c => {
        const segment = el(bar,'span','jt-segment');
        segment.style.backgroundColor = c;
        return segment;
      });
      const list = el(card,'span','jt-breakdown');
      model.lines = outcomes.map((text,i) => {
        const row = el(list,'span','jt-row');
        el(row,'span','jt-outcome-label',text);
        const metric = el(row,'span','jt-value');
        const tr = el(tbody,'tr');
        tr.dataset.path = parent;
        const cells = header.map(() => el(tr,'td'));
        return {metric,cells,tr,index:i};
      });
    } else {
      el(card,'span','jt-title jt-label',label);
      model.countText = el(card,'span','jt-count');
      model.share = el(card,'span','jt-percent jt-share');
      model.mini = el(card,'span','jt-mini');
      model.fill = el(model.mini,'span','jt-mini-fill');
      model.fill.style.backgroundColor = color;
    }
    if (parent && !isOutcome) trace.add(new Option(name,id));
    if (ancestor) {
      const group = svg(links,'g','jt-edge',{'data-to':id});
      const stroke = svg(group,'path','jt-link',{fill:'none',stroke:color});
      const hit = svg(group,'path','jt-hit',{fill:'none',stroke:'transparent','stroke-width':16,'pointer-events':'stroke'});
      const pill = svg(group,'g','jt-pill',{'pointer-events':'none'});
      svg(pill,'rect','',{x:-22,y:-9,width:44,height:18,rx:9,fill:'#fff'});
      const text = svg(pill,'text','',{'text-anchor':'middle',y:4,'font-size':11,fill:'#171717'});
      edges.push({ancestor,model,group,stroke,hit,pill,text});
      listen(hit,'pointerenter',() => hover(id));
      listen(hit,'pointerleave',() => hover(''));
      listen(hit,'click', e => {e.stopPropagation(); lock(id);});
    }
    listen(card,'pointerenter',() => hover(id));
    listen(card,'pointerleave',() => hover(''));
    listen(card,'focus',() => hover(id));
    listen(card,'blur',() => hover(''));
    listen(card,'click',() => {
      const unlock = locked === id;
      lock(id);
      if (isOutcome && !unlock) {
        details.open = true;
        model.lines[0].tr.scrollIntoView({block:'nearest'});
      }
    });
    listen(card,'keydown',e => {
      const siblings = ancestor?.children || [id];
      const index = siblings.indexOf(id);
      const target = {ArrowLeft:parent, ArrowRight:model.children[0],
        ArrowUp:siblings[index-1],ArrowDown:siblings[index+1]}[e.key];
      if (target) { e.preventDefault(); nodes.get(target).card.focus(); }
    });
  }
  add('view',null,0,300,labels.view);
  for (const [i,key] of ['sameCart','otherCart','noCart'].entries()) {
    add(key,'view',1,[160,388,572][i],labels[key]);
    if (key === 'noCart') {
      add(key+'__outcome',key,3,572,'Seven-day outcome',true);
      continue;
    }
    for (const [j,step] of ['again','noMore'].entries()) {
      const leaf = key+'__'+step, y = [103,217,331,445][2*i+j];
      add(leaf,key,2,y,labels[step]);
      add(leaf+'__outcome',leaf,3,y,'Seven-day outcome',true);
    }
  }
  function geometry() {
    width = canvas.clientWidth;
    const usable = width - 16 - 3*56;
    const sizes = [.20,.22,.22,.36].map(f => f*usable);
    const starts = [8];
    sizes.slice(0,-1).forEach((size,i) => starts.push(starts[i]+size+56));
    for (const n of nodes.values()) {
      n.x = starts[n.col]; n.w = sizes[n.col];
      Object.assign(n.card.style,{left:n.x+'px',width:n.w+'px'});
    }
    bridge.style.left = starts[2]+'px';
    bridge.style.width = sizes[2]+'px';
    for (const {ancestor:a,model:b,stroke,hit,pill} of edges) {
      const x1 = a.x+a.w, x2 = b.x, mid = (x1+x2)/2;
      const d = 'M '+x1+' '+a.y+' C '+mid+' '+a.y+' '+mid+' '+b.y+' '+x2+' '+b.y;
      stroke.setAttribute('d',d); hit.setAttribute('d',d);
      pill.setAttribute('transform','translate('+mid+' '+((a.y+b.y)/2)+')');
    }
    if (preview) positionTip(nodes.get(preview));
  }
  function positionTip(n) {
    const x = Math.min(width-tooltip.offsetWidth-4,Math.max(4,n.x+(n.w-tooltip.offsetWidth)/2));
    tooltip.style.left = x+'px';
    tooltip.style.top = Math.max(0,n.card.offsetTop-tooltip.offsetHeight-5)+'px';
  }
  function hover(id) {
    preview = id;
    tooltip.hidden = !id;
    for (const n of nodes.values()) n.card.removeAttribute('aria-describedby');
    if (id) {
      const n = nodes.get(id);
      tooltip.textContent = n.description;
      n.card.setAttribute('aria-describedby',tooltip.id);
      positionTip(n);
    }
    highlight();
  }
  function lock(id) {
    locked = locked === id ? '' : id;
    const node = nodes.get(locked);
    trace.value = node?.isOutcome ? node.parent : node?.parent ? node.id : '';
    hover('');
  }
  function highlight() {
    const selected = nodes.get(locked || preview);
    function state(el,active,dim) {
      el.classList.toggle('jt-active',active);
      el.classList.toggle('jt-dim',dim);
    }
    for (const n of nodes.values()) {
      const active = !!selected && (selected.path.includes(n.id) || n.path.includes(selected.id));
      state(n.card,active,!!selected && !active);
      n.card.classList.toggle('is-locked',n.id === locked);
      n.card.setAttribute('aria-pressed',String(n.id === locked));
    }
    for (const e of edges) state(e.group,e.model.card.classList.contains('jt-active'),e.model.card.classList.contains('jt-dim'));
    const scope = category.selectedOptions[0].text+' · '+month.selectedOptions[0].text;
    subtitle.textContent = scope+' · '+trace.selectedOptions[0].text+' · Percentages of '+(basis === 'parent' ? 'parent step' : 'all views');
    for (const row of tbody.rows) row.classList.toggle('jt-active',!!locked &&
      (row.dataset.path === locked || row.dataset.path+'__outcome' === locked));
  }
  function refresh() {
    const {root} = window.journeyTree(data,category.value,month.value);
    rootCount = root.count;
    const raw = new Map();
    function collect(n) { raw.set(n.id,n); n.children?.forEach(collect); }
    collect(root);
    csvRows = [];
    for (const n of nodes.values()) {
      const source = raw.get(n.isOutcome ? n.parent : n.id);
      n.count = source.count;
      const split = source.outcomes;
      const counts = [split.boughtViewed,split.boughtOther,split.noPurchase];
      const parent = nodes.get(n.parent);
      const ofParent = ratio(n.count,parent?.count ?? rootCount);
      const ofRoot = ratio(n.count,rootCount);
      const rate = ratio(counts[0]+counts[1],n.count);
      const fraction = basis === 'parent' ? ofParent : ofRoot;
      n.fraction = fraction;
      n.description = n.name + ': ' + fmt.format(n.count)+' shoppers, '+percent(ofParent)+' of parent, '+
        percent(ofRoot)+' of all views. '+percent(rate)+' purchased within seven days.';
      n.card.setAttribute('aria-label',n.description);
      n.card.classList.toggle('jt-zero',!n.count);
      if (n.isOutcome) {
        n.rate.textContent = percent(rate)+' purchased in 7 days';
        n.lines.forEach(({metric,cells,index:i}) => {
          const share = ratio(counts[i],n.count);
          n.segments[i].style.width = 100*share+'%';
          metric.textContent = fmt.format(counts[i])+' · '+percent(basis === 'parent' ? share : ratio(counts[i],rootCount));
          const row = [labels[n.path[1]],n.path[1] === 'noCart' ? 'No cart step' : parent.label,
            outcomes[i],counts[i],percent(share),percent(ratio(counts[i],rootCount))];
          csvRows.push(row);
          cells.forEach((cell,index) => cell.textContent = index === 3 ? fmt.format(row[index]) : row[index]);
        });
        n.card.setAttribute('aria-label', n.description+' '+n.lines.map((line,i) => outcomes[i]+': '+line.metric.textContent).join('. '));
      } else {
        n.countText.textContent = fmt.format(n.count);
        n.share.textContent = percent(fraction)+(basis === 'all' || n.col < 2 ? ' of views' : ' of branch');
        n.fill.style.width = 100*fraction+'%';
      }
    }
    for (const {model:n,stroke,group,text} of edges) {
      const w = n.count ? 1.5 + 8.5*Math.log10(Math.max(1,n.count))/Math.log10(Math.max(2,rootCount)) : 1;
      stroke.setAttribute('stroke-width',w);
      stroke.setAttribute('stroke-dasharray',n.count ? 'none' : '1 3');
      group.classList.toggle('jt-zero',!n.count);
      text.textContent = percent(n.fraction);
    }
    basisButtons.forEach((btn,i) => btn.setAttribute('aria-pressed',String((basis === 'all') === Boolean(i))));
    status.textContent = fmt.format(rootCount)+' shoppers followed for seven days from their first recorded product view.';
    hover('');
  }
  listen(category,'change',refresh);
  listen(month,'change',refresh);
  listen(trace,'change',() => { locked = trace.value; hover(''); });
  listen(canvas,'click',e => { if (!e.target.closest('button,.jt-hit')) { locked = ''; trace.value = ''; hover(''); } });
  listen(document,'keydown',e => { if (e.key === 'Escape' && (locked || preview)) { locked = ''; trace.value = ''; hover(''); } });
  listen(download,'click',() => {
    const csv = [header,...csvRows].map(row => row.map(v => '"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url; a.download = 'journey-'+(category.value || 'all-categories')+'-'+(month.value || 'all-months')+'.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });
  const observer = new ResizeObserver(geometry);
  observer.observe(canvas);
  host.disposeTree = () => { observer.disconnect(); events.abort(); };
  refresh();
  geometry();
};
