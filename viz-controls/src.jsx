import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import ConfigProvider from 'antd/es/config-provider';
import Select from 'antd/es/select';
import Segmented from 'antd/es/segmented';
import compactAlgorithm from 'antd/es/theme/themes/compact';
import css from './controls.css';

const theme = {
  algorithm: compactAlgorithm,
  token: {colorPrimary:'#2453a6', colorText:'#171717', colorBgContainer:'#ffffff',
    colorBorder:'#949494', colorPrimaryBg:'#edf2fa', motion:false, fontSize:15, controlHeight:38, borderRadius:6},
  components: {Segmented:{itemSelectedBg:'#171717',itemSelectedColor:'#fff',trackBg:'#f5f5f5'}}
};
const mounted = new Map();
let seq = 0;

function paint(root, element) {
  flushSync(() => root.render(<ConfigProvider theme={theme}>{element}</ConfigProvider>));
}

// Keep Escape atomic even while rc-select is clearing a nonempty search.
function SearchMenu({selectRef,...props}) {
  const [open,setOpen] = React.useState(false);
  const [search,setSearch] = React.useState('');
  function setVisible(value) {
    setOpen(value);
    if (!value) setSearch('');
  }
  return <span onKeyDownCapture={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setVisible(false);
      selectRef.current?.focus();
    }
  }}>
    <Select {...props} ref={selectRef} open={open} onOpenChange={setVisible}
      searchValue={search} onSearch={setSearch}
      aria-controls={open ? props.id+'_list' : undefined}
      aria-owns={open ? props.id+'_list' : undefined} />
  </span>;
}

function searchable(native) {
  const labels = Array.from(native.labels || []);
  const caption = labels.map(label => {
    const copy = label.cloneNode(true);
    copy.querySelectorAll('select,.viz-select-host').forEach(node => node.remove());
    return copy.textContent.trim();
  }).filter(Boolean).join(' ');
  const name = native.getAttribute('aria-label') || caption || native.name || 'Chart filter';
  const anchor = document.createElement('span');
  anchor.className = 'viz-select-host';
  anchor.dataset.nativeId = native.id;
  native.after(anchor);
  const inputId = 'viz-combo-' + (++seq);
  const originalLabels = labels.map(label => label.getAttribute('for'));
  const root = createRoot(anchor);
  const ref = React.createRef();
  const multiple = native.multiple;
  const readValue = () => multiple ? Array.from(native.selectedOptions, option => option.value) : native.value;
  let options = [], selected, disabled, dead = false;
  function refresh(force = false) {
    if (dead) return;
    const value = readValue();
    if (!force && JSON.stringify(selected) === JSON.stringify(value) && disabled === native.disabled) return;
    selected = value;
    disabled = native.disabled;
    if (force) options = Array.from(native.options, opt => ({
      value:opt.value, label:opt.label, disabled:opt.disabled || opt.parentElement?.disabled === true
    }));
    paint(root,<SearchMenu id={inputId} selectRef={ref} aria-label={name}
      aria-labelledby={native.getAttribute('aria-labelledby') || undefined}
      aria-describedby={native.getAttribute('aria-describedby') || undefined}
      value={selected} disabled={disabled} options={options} showSearch virtual={false}
      mode={multiple ? 'multiple' : undefined}
      placeholder={multiple ? 'All departments' : undefined}
      popupRender={menu => <div ref={popup => {
        const holder = popup?.querySelector('.rc-virtual-list-holder');
        if (holder) {
          holder.tabIndex = 0;
          holder.setAttribute('role','region');
          holder.setAttribute('aria-label',name+' options');
        }
      }}>{menu}</div>}
      optionFilterProp="label" popupClassName="viz-select-popup" style={{width:'100%'}}
      onChange={value => {
        if (multiple) {
          for (const option of native.options) option.selected = value.includes(option.value);
        } else {
          if (native.value === value) return;
          native.value = value;
        }
        native.dispatchEvent(new Event('input',{bubbles:true}));
        native.dispatchEvent(new Event('change',{bubbles:true}));
      }} />);
  }
  // Existing charts set .value directly on SVG/row clicks. DOM listeners alone
  // cannot observe that assignment. Forward the native setter without emitting
  // change events, preserving the original chart callback sequence.
  const overrides = [];
  for (const key of ['value','selectedIndex']) {
    if (Object.hasOwn(native,key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,key);
    Object.defineProperty(native,key,{configurable:true, get:descriptor.get, set(value) {
      descriptor.set.call(this,value);
      queueMicrotask(() => refresh());
    }});
    overrides.push(key);
  }
  if (!Object.hasOwn(native,'focus')) {
    Object.defineProperty(native,'focus',{configurable:true,value:opts => ref.current?.focus(opts)});
    overrides.push('focus');
  }
  const onChange = () => refresh();
  const observer = new MutationObserver(() => refresh(true));
  observer.observe(native,{attributes:true,attributeFilter:['disabled','selected','value','label'],
    childList:true,characterData:true,subtree:true});
  const originalHidden = native.hidden;
  native.addEventListener('change',onChange);
  native.addEventListener('input',onChange);
  refresh(true);
  native.hidden = true;
  native.classList.add('viz-native-backed');
  labels.forEach(label => label.htmlFor = inputId);
  return {anchor,dispose() {
    dead = true;
    observer.disconnect();
    native.removeEventListener('change',onChange);
    native.removeEventListener('input',onChange);
    overrides.forEach(key => delete native[key]);
    labels.forEach((label,i) => originalLabels[i] === null ? label.removeAttribute('for') : label.htmlFor = originalLabels[i]);
    native.hidden = originalHidden;
    native.classList.remove('viz-native-backed');
    root.unmount();
    anchor.remove();
  }};
}

function segmented(buttons) {
  const anchor = document.createElement('span');
  anchor.className = 'viz-segment-host';
  anchor.dataset.firstId = buttons[0].id;
  buttons.at(-1).after(anchor);
  const root = createRoot(anchor);
  const options = () => buttons.map(button => ({value:button.id,label:button.textContent.trim(),disabled:button.disabled}));
  const name = buttons[0].parentElement.getAttribute('aria-label') || 'Chart view';
  function refresh() {
    const value = buttons.find(button => button.getAttribute('aria-pressed') === 'true')?.id;
    paint(root,<Segmented aria-label={name} name={'viz-'+buttons[0].id} value={value}
      options={options()} onChange={id => buttons.find(button => button.id === id)?.click()} />);
  }
  const observer = new MutationObserver(refresh);
  const originalHidden = buttons.map(button => button.hidden);
  buttons.forEach(button => {
    button.hidden = true;
    button.classList.add('viz-native-backed');
    observer.observe(button,{attributes:true,attributeFilter:['aria-pressed','disabled'],childList:true,subtree:true});
  });
  refresh();
  return {anchor,dispose() {
    observer.disconnect();
    buttons.forEach((button,i) => {
      button.hidden = originalHidden[i];
      button.classList.remove('viz-native-backed');
    });
    root.unmount(); anchor.remove();
  }};
}

// Called by the article once the native charts have finished rendering.
window.enhanceVizControls = function enhanceVizControls() {
  if (window.prerenderCharts || window.__DISABLE_VIZ_CONTROLS__) return;
  const story = document.getElementById('story');
  if (!story) return;
  if (!document.getElementById('viz-controls-styles')) {
    const style = document.createElement('style');
    style.id = 'viz-controls-styles';
    style.textContent = css;
    document.head.append(style);
  }
  for (const [control,binding] of mounted) {
    if (!story.contains(control) || !binding.anchor.isConnected) {
      binding.dispose(); mounted.delete(control);
    }
  }
  story.querySelectorAll('select:not([data-native-control])').forEach(native => {
    if (!mounted.has(native)) mounted.set(native,searchable(native));
  });
  for (const ids of [['view-sales','view-visits'],['monthly-sales','compare-sales'],['monthly-visits','compare-visits'],['tree-parent','tree-all'],['price-same','price-any']]) {
    const buttons = ids.map(id => document.getElementById(id));
    if (buttons.every(button => button && story.contains(button)) && !mounted.has(buttons[0]))
      mounted.set(buttons[0],segmented(buttons));
  }
};
