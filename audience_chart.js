// EDA 11, using full-period distinct people in each department.
window.renderAudienceChart = function renderAudienceChart(data) {
  const host = document.getElementById('audience-chart');
  if (!host) return;
  const number = new Intl.NumberFormat('en-US');
  const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 2});
  const label = category => category === 'Unknown' ? 'Missing department' :
    category.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const rows = [...data].sort((a, b) => b.users - a.users);
  if (!rows.length || rows.some(r => !Number.isSafeInteger(r.users) || r.users <= 0 ||
      !Number.isSafeInteger(r.buyers) || r.buyers < 0 || r.buyers > r.users)) {
    throw new Error('Audience chart requires positive user counts and valid buyer counts.');
  }

  function add(parent, tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function svg(parent, tag, attrs, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  host.replaceChildren();
  const picker = add(host, 'label', 'Department');
  picker.className = 'aud-picker';
  const select = add(picker, 'select');
  select.id = 'audience-category';
  select.add(new Option('All departments', ''));
  for (const row of [...rows].sort((a,b) => label(a.category).localeCompare(label(b.category)))) {
    select.add(new Option(label(row.category), row.category));
  }
  const axisTitle = add(host, 'p', 'Buyer reach (% of active users who purchased)');
  axisTitle.className = 'aud-axis';
  const plot = svg(host, 'svg', {class: 'aud-plot', role: 'group',
    'aria-label': 'Buyer reach by department audience size. Select a point to update the journey tree.'});
  const caption = add(host, 'p', 'Distinct active users (logarithmic scale)');
  caption.className = 'aud-x-title';
  const status = add(host, 'p');
  status.className = 'aud-status';
  status.setAttribute('role', 'status');
  const details = add(host, 'details');
  add(details, 'summary', 'Exact counts by department');
  const table = add(details, 'table');
  const head = add(add(table, 'thead'), 'tr');
  for (const name of ['Department', 'Active users', 'Buyers', 'Buyer reach']) add(head, 'th', name).scope = 'col';
  const body = add(table, 'tbody');
  const marks = new Map();
  const description = r => label(r.category) + ': ' + number.format(r.buyers) + ' buyers among ' +
    number.format(r.users) + ' active users (' + percent.format(r.buyers / r.users) + ' buyer reach).';

  function choose(category, linkTree) {
    select.value = category;
    for (const [key, mark] of marks) mark.setAttribute('aria-pressed', String(key === category));
    const row = rows.find(r => r.category === category);
    status.textContent = row ? description(row) :
      'Select a department to see its seven-day journeys across all months.';
    if (linkTree) {
      const treeCategory = document.getElementById('tree-category');
      const treeMonth = document.getElementById('tree-month');
      if (treeCategory) {
        if (treeMonth) treeMonth.value = '';
        treeCategory.value = category;
        treeCategory.dispatchEvent(new Event('change', {bubbles: true}));
      }
    }
  }

  const minLog = Math.floor(Math.log10(rows.at(-1).users));
  const maxLog = Math.max(minLog + 1, Math.ceil(Math.log10(rows[0].users)));
  const maxRate = Math.max(...rows.map(r => r.buyers / r.users));
  const step = maxRate <= 0.2 ? 0.025 : 0.1;
  const steps = Math.max(1, Math.ceil(maxRate / step));
  // Percent coordinates follow the container width; text and point sizes stay legible.
  const x = users => 13 + 81 * (Math.log10(users) - minLog) / (maxLog - minLog) + '%';
  const y = rate => 270 - 248 * rate / (steps * step);
  for (let i = 0; i <= steps; i++) {
    const height = y(i * step);
    svg(plot, 'line', {class: 'aud-grid', x1: '13%', x2: '94%', y1: height, y2: height});
    svg(plot, 'text', {class: 'aud-tick', x: '11%', y: height + 4, 'text-anchor': 'end'}, percent.format(i * step));
  }
  const short = new Intl.NumberFormat('en-US', {notation: 'compact'});
  for (let power = minLog; power <= maxLog; power++) {
    const value = 10 ** power;
    svg(plot, 'text', {class: 'aud-tick', x: x(value), y: 293, 'text-anchor': 'middle'}, short.format(value));
  }
  rows.forEach((r, index) => {
    const row = add(body, 'tr');
    add(row, 'th', label(r.category)).scope = 'row';
    for (const val of [number.format(r.users), number.format(r.buyers), percent.format(r.buyers / r.users)]) add(row, 'td', val);
    const cx = x(r.users), cy = y(r.buyers / r.users);
    const mark = svg(plot, 'g', {class: 'aud-mark', role: 'button', tabindex: 0,
      'aria-label': description(r), 'data-category': r.category});
    marks.set(r.category, mark);
    svg(mark, 'title', {}, description(r));
    svg(mark, 'circle', {class: 'aud-hit', cx, cy, r: 11});
    svg(mark, 'circle', {class: 'aud-dot', cx, cy, r: 5});
    if (index < 5) svg(plot, 'text', {class: 'aud-label', x: cx, y: cy - 9, 'text-anchor': 'end'}, label(r.category));
    mark.addEventListener('click', () => choose(r.category, true));
    mark.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose(r.category, true);
      }
    });
  });
  select.addEventListener('change', () => choose(select.value, true));
  choose('', false);
};
