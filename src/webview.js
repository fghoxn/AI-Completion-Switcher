'use strict';

const path = require('path');

const SHARED_CSS = `
:root {
  --pad: 10px;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  color: var(--vscode-foreground);
  background: transparent;
}
body.panel-view { background: var(--vscode-editor-background); }
.wrap { padding: var(--pad); display: flex; flex-direction: column; gap: 10px; }
h2 {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--vscode-descriptionForeground);
  margin: 0 0 6px 0;
}
.hidden { display: none !important; }
.muted { color: var(--vscode-descriptionForeground); }
.section {
  border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.25));
  border-radius: 6px;
  padding: 8px;
  background: var(--vscode-sideBarSectionHeader-background, transparent);
}
.row { display: flex; align-items: center; gap: 6px; }
.spread { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.grow { flex: 1 1 auto; min-width: 0; }

button {
  font-family: inherit;
  font-size: inherit;
  color: var(--vscode-button-foreground, #fff);
  background: var(--vscode-button-background);
  border: none;
  border-radius: 4px;
  padding: 5px 10px;
  cursor: pointer;
  white-space: nowrap;
}
button:hover { background: var(--vscode-button-hoverBackground); }
button.secondary {
  color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
  background: var(--vscode-button-secondaryBackground, rgba(128,128,128,.2));
}
button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,.3)); }
button.link {
  background: transparent;
  color: var(--vscode-textLink-foreground);
  padding: 2px 4px;
}
button.link:hover { text-decoration: underline; }
button:disabled { opacity: .45; cursor: default; }
button.small { padding: 3px 7px; font-size: 11px; }

/* mode cards */
.modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.mode {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 9px 4px;
  border-radius: 6px;
  border: 1.5px solid var(--vscode-panel-border, rgba(128,128,128,.3));
  background: var(--vscode-editorWidget-background, rgba(128,128,128,.06));
  color: var(--vscode-foreground);
  font-weight: 600;
}
.mode .icon { font-size: 16px; line-height: 1; }
.mode .label { font-size: 12px; }
.mode.active {
  border-color: var(--vscode-focusBorder, #007acc);
  background: var(--vscode-list-activeSelectionBackground, rgba(0,122,204,.2));
  color: var(--vscode-list-activeSelectionForeground, var(--vscode-foreground));
}
.mode:hover { border-color: var(--vscode-focusBorder, #007acc); }

/* selects and inputs */
select, input[type="number"] {
  width: 100%;
  font-family: inherit;
  font-size: inherit;
  color: var(--vscode-input-foreground);
  background: var(--vscode-input-background);
  border: 1px solid var(--vscode-input-border, rgba(128,128,128,.35));
  border-radius: 3px;
  padding: 4px 6px;
  outline: none;
}
select:focus, input:focus { border-color: var(--vscode-focusBorder, #007acc); }
input[type="range"] {
  width: 100%;
  accent-color: var(--vscode-button-background);
  margin: 4px 0 0 0;
}
.field { margin-bottom: 8px; }
.field:last-child { margin-bottom: 0; }
.field-label { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 12px; }
.badge {
  display: inline-block;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 8px;
  background: var(--vscode-badge-background);
  color: var(--vscode-badge-foreground);
  margin-left: 4px;
}
.badge.good { background: var(--vscode-testing-iconPassed, #2ea043); color: #fff; }
.badge.recommended { background: var(--vscode-button-background); color: #fff; }

/* service rows */
.svc { display: flex; flex-direction: column; gap: 5px; }
.svc-row {
  display: flex; align-items: center; gap: 6px;
  font-size: 12px;
  padding: 5px 6px;
  border-radius: 4px;
  background: var(--vscode-editorWidget-background, rgba(128,128,128,.06));
}
.dot { width: 8px; height: 8px; border-radius: 50%; background: #888; flex: 0 0 auto; }
.dot.ok { background: #3fb950; }
.dot.warn { background: #d29922; }
.dot.err { background: #f85149; }
.svc-name { font-weight: 600; flex: 0 0 auto; }
.svc-meta { color: var(--vscode-descriptionForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* memory */
.gauge { display: flex; flex-direction: column; gap: 5px; }
.mem-big { font-size: 26px; font-weight: 700; line-height: 1; }
.mem-big.small { font-size: 20px; }
.mem-sub { font-size: 11px; color: var(--vscode-descriptionForeground); }
.bar { height: 8px; border-radius: 4px; background: rgba(128,128,128,.25); overflow: hidden; }
.bar > div { height: 100%; border-radius: 4px; background: var(--vscode-button-background); transition: width .3s ease; }
.bar > div.warn { background: #d29922; }
.bar > div.crit { background: #f85149; }
.legend { display: flex; gap: 10px; font-size: 11px; color: var(--vscode-descriptionForeground); flex-wrap: wrap; }

.toast {
  position: sticky; top: 0; z-index: 5;
  padding: 7px 9px; border-radius: 5px; font-size: 12px;
  background: var(--vscode-notifications-background, #2d2d2d);
  color: var(--vscode-notifications-foreground, #eee);
  border: 1px solid var(--vscode-notifications-border, rgba(128,128,128,.4));
  white-space: pre-wrap;
}
.toast.error { border-color: #f85149; }
.toast.ok { border-color: #3fb950; }
.busy { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }
.spinner {
  width: 11px; height: 11px; border-radius: 50%;
  border: 2px solid var(--vscode-descriptionForeground);
  border-top-color: transparent;
  animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.footer { display: flex; gap: 4px; flex-wrap: wrap; font-size: 11px; }
.kv { display: flex; justify-content: space-between; font-size: 12px; gap: 8px; }
.kv .k { color: var(--vscode-descriptionForeground); }

/* monitor panel */
body.panel-view .wrap { max-width: 820px; margin: 0 auto; padding: 16px; gap: 14px; }
body.panel-view h2 { font-size: 12px; }
body.panel-view .section { padding: 12px; }
.hero { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: center; }
@media (max-width: 520px) { .hero { grid-template-columns: 1fr; } }
.hero-num { font-size: 44px; font-weight: 800; line-height: 1; }
.hero-label { font-size: 12px; color: var(--vscode-descriptionForeground); margin-top: 4px; }
.metrics { display: flex; flex-direction: column; gap: 8px; }
.metric .bar { margin-top: 3px; }
canvas.spark { width: 100%; height: 90px; display: block; }
.svc-card {
  border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.25));
  border-radius: 6px; padding: 8px;
  display: flex; flex-direction: column; gap: 4px;
  background: var(--vscode-editorWidget-background, rgba(128,128,128,.05));
}
.svc-card .title { font-weight: 600; font-size: 12px; display: flex; align-items: center; gap: 6px; }
.svc-card .model { font-size: 12px; word-break: break-all; }
.svc-card .actions { display: flex; gap: 6px; margin-top: 2px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 520px) { .grid2 { grid-template-columns: 1fr; } }

/* section header + segmented control */
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.sec-head h2 { margin: 0; }
.seg { display: inline-flex; border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35)); border-radius: 4px; overflow: hidden; }
.seg button { background: transparent; color: var(--vscode-foreground); border: none; border-radius: 0; padding: 2px 8px; font-size: 11px; }
.seg button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground, #fff); }

/* merged model + service cards */
.model-card {
  border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.25));
  border-radius: 6px; padding: 8px; margin-bottom: 8px;
  background: var(--vscode-editorWidget-background, rgba(128,128,128,.05));
  display: flex; flex-direction: column; gap: 6px;
}
.model-card:last-child { margin-bottom: 0; }
.mc-head { display: flex; align-items: center; gap: 6px; }
.mc-name { font-weight: 600; font-size: 12px; flex: 0 0 auto; }
.mc-head .spacer { flex: 1 1 auto; }
.mc-meta { color: var(--vscode-descriptionForeground); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-pill { display: inline-flex; align-items: center; gap: 4px; border: 1px solid rgba(128,128,128,.5); border-radius: 999px; padding: 0 8px 0 6px; font-size: 10px; line-height: 16px; color: var(--vscode-descriptionForeground); white-space: nowrap; flex: 0 0 auto; }
.status-pill .dot { width: 7px; height: 7px; }
.mc-head .small.secondary { padding: 1px 6px; font-size: 10px; }
.mc-actions { display: flex; gap: 6px; }

/* toggle switch */
.switch { position: relative; width: 34px; height: 18px; padding: 0; border: none; border-radius: 9px; background: rgba(128,128,128,.4); cursor: pointer; flex: 0 0 auto; transition: background .15s ease; }
.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 0 2px rgba(0,0,0,.4); transition: left .15s ease; }
.switch[aria-checked="true"] { background: var(--vscode-button-background, #0a84ff); }
.switch[aria-checked="true"]::after { left: 18px; }
.switch:disabled { opacity: .5; cursor: default; }

/* memory charts */
.stackbar { display: flex; gap: 0; height: 14px; }
.stackbar.slim { height: 9px; margin-top: 3px; }
.seg-block { display: flex; height: 100%; border: 1px solid rgba(255,255,255,.38); border-radius: 3px; overflow: hidden; box-shadow: 0 0 0 1px rgba(0,0,0,.35); }
.seg-block > div { height: 100%; transition: width .3s ease; }
.mem-legend { display: flex; flex-direction: column; gap: 3px; font-size: 11px; margin-top: 6px; }
.mem-legend .li { display: flex; align-items: center; gap: 6px; }
.mem-legend .li.sub { padding-left: 15px; }
.mem-legend .chip { width: 9px; height: 9px; border-radius: 2px; flex: 0 0 auto; }
.mem-legend .lbl { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mem-legend .val { color: var(--vscode-descriptionForeground); white-space: nowrap; }
.pie-wrap { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 6px; }
.pie { position: relative; width: 138px; height: 138px; flex: 0 0 auto; }
.pie svg { width: 100%; height: 100%; display: block; }
.pie-center { position: absolute; inset: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; pointer-events: none; }
.pie-center .big { font-size: 14px; font-weight: 700; line-height: 1.15; }
.pie-center .small { font-size: 9px; color: var(--vscode-descriptionForeground); line-height: 1.2; margin-top: 1px; }
.pie-side { flex: 1 1 150px; min-width: 150px; }
.chart-cap { font-size: 10px; color: var(--vscode-descriptionForeground); margin: 2px 0 3px 0; }
`;

// Webview runtime. Plain ES5-ish JS, no template literals to keep the HTML simple.
const SHARED_JS = `
(function () {
  const vscode = acquireVsCodeApi();
  const i18n = __I18N__;
  const kind = '__KIND__';
  let state = __STATE__;
  let toastTimer = null;
  let lastMessageId = 0;
  let dragging = false;
  let renderTimer = null;
  let pointerDown = false;
  const drafts = {};

  function t(key) {
    let text = (i18n.dict && i18n.dict[key]) || key;
    for (let i = 1; i < arguments.length; i += 1) {
      text = text.split('{' + (i - 1) + '}').join(String(arguments[i]));
    }
    return text;
  }

  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, children) {
    const element = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        if (key === 'className') element.className = attrs[key];
        else if (key === 'text') element.textContent = attrs[key];
        else if (key === 'html') element.innerHTML = attrs[key];
        else element.setAttribute(key, attrs[key]);
      }
    }
    for (const child of children || []) {
      if (child) element.appendChild(child);
    }
    return element;
  }

  function bytes(value) {
    if (!value || value <= 0) return '0 MB';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = value; let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return size.toFixed(unit >= 3 ? 2 : 1) + ' ' + units[unit];
  }

  function duration(ms) {
    if (!ms || ms < 0) return '—';
    const total = Math.floor(ms / 1000);
    const hh = Math.floor(total / 3600);
    const mm = Math.floor((total % 3600) / 60);
    const ss = total % 60;
    if (hh > 0) return hh + 'h ' + mm + 'm';
    if (mm > 0) return mm + 'm ' + ss + 's';
    return ss + 's';
  }

  function pct(value) { return Math.max(0, Math.min(100, Number(value) || 0)); }

  function action(name, payload, source) {
    vscode.postMessage({ type: 'action', action: name, payload: payload || {}, source: source || null });
  }

  // The extension pushes a new state every few seconds (memory sampler). A full
  // re-render while the user is typing in a number field would reset the value,
  // and rebuilding an open <select> dropdown closes it. So: defer renders while
  // a form control has focus, and remember draft values across forced renders.
  function isFormFocused() {
    const el = document.activeElement;
    return Boolean(el) && el.nodeType === 1 && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
  }

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () {
      renderTimer = null;
      if (!isFormFocused()) render();
    }, 250);
  }

  function showToast(text, level) {
    const toast = $('toast');
    if (!toast) return;
    if (!text) { toast.className = 'toast hidden'; return; }
    toast.textContent = text;
    toast.className = 'toast' + (level ? ' ' + level : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.className = 'toast hidden'; }, 6000);
  }

  // ---- memory charts -------------------------------------------------------
  const SLICE_COLORS = {
    models: '#28314e',
    vscode: '#658ae4',
    other: '#800020',
    autocomplete: '#f6c12c',
    chat: '#063c85',
    free: 'rgba(128,128,128,.35)',
  };

  let memoryScheme = 'bars';
  try {
    const savedState = vscode.getState && vscode.getState();
    if (savedState && savedState.memoryScheme === 'pie') memoryScheme = 'pie';
  } catch (error) { memoryScheme = 'bars'; }

  function setMemoryScheme(scheme) {
    memoryScheme = scheme === 'pie' ? 'pie' : 'bars';
    try { vscode.setState({ memoryScheme: memoryScheme }); } catch (error) { /* ignore */ }
    renderMemory();
  }

  function pctOf(value, total) { return total > 0 ? (Number(value) || 0) / total * 100 : 0; }

  function svgEl(name, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const key of Object.keys(attrs || {})) node.setAttribute(key, attrs[key]);
    return node;
  }

  function donut(slices, centerBig, centerSmall, separatorFractions) {
    const wrap = h('div', { className: 'pie' });
    const svg = svgEl('svg', { viewBox: '0 0 120 120' });
    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    const total = slices.reduce(function (sum, slice) { return sum + Math.max(0, slice.value || 0); }, 0);
    const ring = svgEl('circle', { cx: '60', cy: '60', r: String(radius), fill: 'none', 'stroke-width': '18' });
    ring.style.stroke = 'rgba(128,128,128,.18)';
    svg.appendChild(ring);
    let offset = 0;
    slices.forEach(function (slice) {
      const value = Math.max(0, slice.value || 0);
      if (!total || !value) return;
      const fraction = value / total;
      const arc = svgEl('circle', {
        cx: '60', cy: '60', r: String(radius), fill: 'none', 'stroke-width': '18',
        'stroke-dasharray': (fraction * circumference).toFixed(2) + ' ' + (circumference - fraction * circumference).toFixed(2),
        'stroke-dashoffset': String(-(offset * circumference)),
        transform: 'rotate(-90 60 60)',
      });
      arc.style.stroke = slice.color;
      svg.appendChild(arc);
      offset += fraction;
      if (slice.caption && fraction >= 0.06) {
        const mid = (offset - fraction / 2) * Math.PI * 2 - Math.PI / 2;
        const text = svgEl('text', {
          x: (60 + Math.cos(mid) * radius).toFixed(1),
          y: (60 + Math.sin(mid) * radius).toFixed(1),
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
          'font-size': '8',
          'font-weight': '600',
          fill: '#fff',
        });
        text.textContent = slice.caption;
        svg.appendChild(text);
      }
    });
    if (Array.isArray(separatorFractions) && total > 0) {
      separatorFractions.forEach(function (fraction) {
        const value = Math.min(1, Math.max(0, Number(fraction) || 0));
        if (!value) return;
        const angle = (value % 1) * Math.PI * 2 - Math.PI / 2;
        const separator = svgEl('line', {
          x1: (60 + Math.cos(angle) * 33).toFixed(1),
          y1: (60 + Math.sin(angle) * 33).toFixed(1),
          x2: (60 + Math.cos(angle) * 51).toFixed(1),
          y2: (60 + Math.sin(angle) * 51).toFixed(1),
          'stroke-width': '3',
          'stroke-linecap': 'butt',
        });
        separator.style.stroke = 'var(--vscode-editor-background, #1e1e1e)';
        svg.appendChild(separator);
      });
    }
    wrap.appendChild(svg);
    if (centerBig) {
      wrap.appendChild(h('div', { className: 'pie-center' }, [
        h('div', { className: 'big', text: centerBig }),
        centerSmall ? h('div', { className: 'small', text: centerSmall }) : null,
      ]));
    }
    return wrap;
  }

  function segmentsBar(groups, slim) {
    const bar = h('div', { className: 'stackbar' + (slim ? ' slim' : '') });
    let total = 0;
    groups.forEach(function (parts) {
      parts.forEach(function (part) { total += Math.max(0, part.value || 0); });
    });
    if (!total) return bar;
    groups.forEach(function (parts) {
      let sum = 0;
      parts.forEach(function (part) { sum += Math.max(0, part.value || 0); });
      if (!sum) return;
      const block = h('div', { className: 'seg-block', title: bytes(sum) });
      block.style.width = (sum / total * 100).toFixed(2) + '%';
      parts.forEach(function (part) {
        const value = Math.max(0, part.value || 0);
        if (!value) return;
        const seg = h('div');
        seg.style.width = (value / sum * 100).toFixed(2) + '%';
        seg.style.background = part.color;
        block.appendChild(seg);
      });
      bar.appendChild(block);
    });
    return bar;
  }

  function legendRows(rows) {
    const box = h('div', { className: 'mem-legend' });
    rows.forEach(function (row) {
      const item = h('div', { className: 'li' + (row.sub ? ' sub' : '') }, [
        h('span', { className: 'chip' }),
        h('span', { className: 'lbl', text: row.label }),
        h('span', { className: 'val', text: row.val }),
      ]);
      item.firstChild.style.background = row.color;
      box.appendChild(item);
    });
    return box;
  }

  function computeMemorySlices(memory, stopped) {
    const system = (memory && memory.system) || {};
    const breakdown = (memory && memory.breakdown) || {};
    const used = Number(system.usedBytes) || 0;
    const total = Number(system.totalBytes) || 0;
    const models = stopped
      ? 0
      : (Number(breakdown.modelsBytes) || Number(memory && memory.totalFootprintBytes) || 0);
    const vscodeBody = Number(breakdown.vscodeBytes) || 0;
    // The firmware board was removed in 0.2.5; its share is folded into "other apps".
    const other = Math.max(0, used - models - vscodeBody);
    const free = Math.max(0, total - used);
    const pct = function (value) { return pctOf(value, total); };
    return {
      used: used,
      total: total,
      free: free,
      models: models,
      vscodeBody: vscodeBody,
      other: other,
      usedPct: pct(used),
      freePct: pct(free),
      modelsPct: pct(models),
      vscodePct: pct(vscodeBody + models),
      vscodeBodyPct: pct(vscodeBody),
      otherPct: pct(other),
    };
  }

  // Every percentage is relative to system total memory (total = 100%).
  function systemLegendRows(data) {
    const fmt = function (label, color, value, sub) {
      const ratio = data.total > 0 ? (value / data.total) * 100 : 0;
      return { label: label, color: color, sub: Boolean(sub), val: ratio.toFixed(1) + '% · ' + bytes(value) };
    };
    return [
      fmt(t('mem.vscode'), SLICE_COLORS.vscode, data.vscodeBody + data.models),
      fmt(t('mem.vscodeBody'), SLICE_COLORS.vscode, data.vscodeBody, true),
      fmt(t('mem.vscodeModels'), SLICE_COLORS.models, data.models, true),
      fmt(t('mem.otherApps'), SLICE_COLORS.other, data.other),
      fmt(t('mem.free'), SLICE_COLORS.free, data.free),
    ];
  }

  function modelSlicesFor(memory) {
    const list = ((memory && memory.modelSlices) || []).filter(function (slice) { return Number(slice.bytes) > 0; });
    const total = list.reduce(function (sum, slice) { return sum + (Number(slice.bytes) || 0); }, 0);
    return list.map(function (slice) {
      const value = Number(slice.bytes) || 0;
      return {
        role: slice.role,
        label: slice.role === 'autocomplete' ? t('svc.autocomplete') : t('svc.chat'),
        value: value,
        pct: total > 0 ? (value / total) * 100 : 0,
        color: slice.role === 'autocomplete' ? SLICE_COLORS.autocomplete : SLICE_COLORS.chat,
      };
    });
  }

  function modelLegendRows(models) {
    return models.map(function (slice) {
      return {
        label: slice.label,
        color: slice.color,
        val: slice.pct.toFixed(1) + '% · ' + bytes(slice.value),
      };
    });
  }

  function memoryBarsView(data, memoryRef) {
    const box = h('div');
    box.appendChild(h('div', { className: 'kv' }, [
      h('span', { className: 'k', text: t('mem.systemUsedShort') }),
      h('span', { text: bytes(data.used) + ' / ' + bytes(data.total) + ' (' + data.usedPct.toFixed(0) + '%)' }),
    ]));
    box.appendChild(segmentsBar([
      [{ value: data.vscodeBody, color: SLICE_COLORS.vscode }, { value: data.models, color: SLICE_COLORS.models }],
      [{ value: data.other, color: SLICE_COLORS.other }],
      [{ value: data.free, color: SLICE_COLORS.free }],
    ]));
    box.appendChild(legendRows(systemLegendRows(data)));
    box.appendChild(h('div', { className: 'chart-cap', text: t('mem.chartHint') }));
    box.appendChild(h('div', { className: 'kv', style: 'margin-top:10px' }, [
      h('span', { className: 'k', text: t('mem.localModel') }),
      h('span', { text: bytes(data.models) }),
    ]));
    const models = data.models > 0 ? modelSlicesFor(memoryRef) : [];
    if (models.length) {
      box.appendChild(segmentsBar(models.map(function (slice) { return [{ value: slice.value, color: slice.color }]; }), true));
      box.appendChild(legendRows(modelLegendRows(models)));
    } else {
      box.appendChild(h('div', { className: 'muted small', text: t('mem.noModels') }));
    }
    return box;
  }

  function memoryPieView(data, memoryRef) {
    const box = h('div');
    const caption = function (ratio) { return ratio >= 6 ? ratio.toFixed(0) + '%' : ''; };
    const slices = [
      { value: data.vscodeBody, color: SLICE_COLORS.vscode, caption: caption(data.vscodeBodyPct) },
      { value: data.models, color: SLICE_COLORS.models, caption: caption(data.modelsPct) },
      { value: data.other, color: SLICE_COLORS.other, caption: caption(data.otherPct) },
      { value: data.free, color: SLICE_COLORS.free, caption: caption(data.freePct) },
    ];
    const sliceTotal = data.vscodeBody + data.models + data.other + data.free;
    const systemFractions = sliceTotal > 0 ? [
      (data.vscodeBody + data.models) / sliceTotal,
      (data.vscodeBody + data.models + data.other) / sliceTotal,
      1,
    ] : [];
    box.appendChild(h('div', { className: 'pie-wrap' }, [
      donut(slices, bytes(data.used), t('mem.systemUsedShort') + ' · ' + data.usedPct.toFixed(0) + '%', systemFractions),
      h('div', { className: 'pie-side' }, [legendRows(systemLegendRows(data))]),
    ]));
    box.appendChild(h('div', { className: 'chart-cap', text: t('mem.chartHint') }));
    const models = data.models > 0 ? modelSlicesFor(memoryRef) : [];
    const modelTotal = models.reduce(function (sum, slice) { return sum + slice.value; }, 0);
    const modelFractions = [];
    if (models.length > 1 && modelTotal > 0) {
      let acc = 0;
      models.slice(0, -1).forEach(function (slice) {
        acc += slice.value / modelTotal;
        modelFractions.push(acc);
      });
      modelFractions.push(1);
    }
    box.appendChild(h('div', { className: 'pie-wrap', style: 'margin-top:10px' }, [
      donut(models.length
        ? models.map(function (slice) { return { value: slice.value, color: slice.color, caption: slice.pct >= 6 ? slice.pct.toFixed(0) + '%' : '' }; })
        : [{ value: 1, color: 'rgba(128,128,128,.35)', caption: '' }], bytes(data.models), t('mem.modelsTotal'), modelFractions),
      h('div', { className: 'pie-side' }, [models.length
        ? legendRows(modelLegendRows(models))
        : h('div', { className: 'muted small', text: t('mem.noModels') })]),
    ]));
    return box;
  }

  function renderModes() {
    const buttons = document.querySelectorAll('.mode');
    buttons.forEach(function (button) {
      const active = button.getAttribute('data-mode') === state.mode;
      button.classList.toggle('active', active);
      button.disabled = Boolean(state.busy);
    });
  }

  function optionLabel(model) {
    const meta = [];
    if (model.paramsLabel) meta.push(model.paramsLabel);
    if (model.quant && model.quant !== 'unknown') meta.push(model.quant);
    if (model.contextLength) meta.push(Math.round(model.contextLength / 1024) + 'K');
    if (model.format === 'gguf') meta.push('GGUF');
    let label = model.name + (meta.length ? ' · ' + meta.join(' ') : '');
    if (!model.startable) label += ' (' + (i18n.lang === 'zh' ? '需自行启动' : 'external') + ')';
    return label;
  }

  function buildSelect(role, value) {
    const select = document.createElement('select');
    select.id = role + 'Model';
    select.setAttribute('data-role', role);
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = t('model.none');
    select.appendChild(placeholder);
    const models = state.models || [];
    for (const model of models) {
      if (model.format !== 'mlx') continue;
      const option = document.createElement('option');
      option.value = model.id;
      let label = optionLabel(model);
      const recommended = state.recommended && state.recommended[role];
      if (recommended && recommended.id === model.id) label += '  ★ ' + t('model.recommended');
      option.textContent = label;
      if (!model.startable) option.disabled = true;
      select.appendChild(option);
    }
    if (value) select.value = value;
    select.addEventListener('change', function () {
      drafts['model:' + role] = select.value;
      action('selectModel', { role: role, id: select.value });
      // Release focus so the pending busy/status render can flush, while the
      // draft keeps the chosen model visible until the extension confirms it.
      select.blur();
    });
    return select;
  }

  function renderModels() {
    const container = $('modelsBody');
    if (!container) return;
    container.textContent = '';
    const models = state.models || [];
    if (models.length === 0) {
      container.appendChild(h('div', { className: 'muted', text: state.scan && state.scan.scannedAt ? t('model.noModels') : t('msg.scanning') }));
      return;
    }
    const services = state.services || {};
    for (const role of ['autocomplete', 'chat']) {
      const status = services[role] || {};
      const card = h('div', { className: 'model-card' });

      const roleLabel = role === 'autocomplete' ? t('svc.autocomplete') : t('svc.chat');
      const head = h('div', { className: 'mc-head' });
      const inlineStatus = status.healthy ? t('status.running') : status.pid ? t('status.loading') : t('status.offline');
      const dotClass = status.healthy ? 'dot ok' : status.pid ? 'dot warn' : 'dot';
      head.appendChild(h('span', { className: 'mc-name', text: roleLabel }));
      head.appendChild(h('span', { className: 'status-pill' }, [
        h('span', { className: dotClass }),
        h('span', { text: inlineStatus }),
      ]));
      head.appendChild(h('span', { className: 'spacer' }));
      const restart = h('button', { className: 'small secondary', text: t('btn.restart') });
      restart.disabled = Boolean(state.busy);
      restart.addEventListener('click', function () { action('restart', { role: role }); });
      head.appendChild(restart);
      const toggle = h('button', { className: 'switch', 'aria-checked': status.healthy ? 'true' : 'false', role: 'switch' });
      toggle.type = 'button';
      toggle.setAttribute('aria-label', (status.healthy ? t('btn.stop') : t('btn.start')) + ' ' + roleLabel);
      toggle.title = status.healthy ? t('btn.stop') : t('btn.start');
      if (state.busy) toggle.disabled = true;
      toggle.addEventListener('click', function () {
        action(status.healthy ? 'stopService' : 'startService', { role: role });
      });
      head.appendChild(toggle);
      card.appendChild(head);

      const draftKey = 'model:' + role;
      const pendingModel = drafts[draftKey];
      if (pendingModel && state.selected && state.selected[role] === pendingModel) {
        delete drafts[draftKey];
      }
      const selected = pendingModel || (state.selected ? state.selected[role] : null);
      const recommended = state.recommended && state.recommended[role];
      const field = h('div', { className: 'field' });
      const labelRow = h('div', { className: 'field-label' }, [
        h('span', { className: 'muted', text: role === 'autocomplete' ? t('model.autocomplete') : t('model.chat') }),
      ]);
      if (recommended && recommended.id === selected) {
        labelRow.appendChild(h('span', { className: 'badge good', text: t('model.recommended') }));
      }
      field.appendChild(labelRow);
      field.appendChild(buildSelect(role, selected));
      card.appendChild(field);

      container.appendChild(card);
    }
    const scanInfo = $('scanInfo');
    if (scanInfo) {
      const fontCount = models.length;
      scanInfo.textContent = fontCount + ' ' + (i18n.lang === 'zh' ? '个模型' : 'models');
    }
  }

  function renderContext() {
    const container = $('contextBody');
    if (!container) return;
    container.textContent = '';
    const config = state.config || {};
    const contextConfig = config.context || { autocomplete: 8192, chat: 8192 };
    for (const role of ['autocomplete', 'chat']) {
      const draftKey = 'ctx:' + role;
      const stateValue = Number(contextConfig[role]) || 8192;
      const draft = drafts[draftKey];
      const shownValue = draft != null ? draft : String(stateValue);
      const numericValue = Number(shownValue) || stateValue;
      const field = h('div', { className: 'field' });
      const labelRow = h('div', { className: 'field-label' }, [
        h('span', { text: role === 'autocomplete' ? t('ctx.autocomplete') : t('ctx.chat') }),
        h('span', { className: 'muted', id: 'ctxValue-' + role, text: shownValue + ' tokens' }),
      ]);
      field.appendChild(labelRow);
      const input = h('input', { type: 'number', min: '4096', max: '16384', step: '256', value: shownValue, id: 'ctxInput-' + role });
      input.addEventListener('input', function () {
        drafts[draftKey] = input.value;
        const badge = $('ctxValue-' + role);
        if (badge) badge.textContent = input.value + ' tokens';
      });
      const sliderStep = Math.max(4096, Math.min(16384, Math.round(numericValue / 256) * 256));
      const slider = h('input', { type: 'range', min: '4096', max: '16384', step: '256', value: String(sliderStep), id: 'ctxRange-' + role });
      slider.addEventListener('input', function () {
        drafts[draftKey] = slider.value;
        input.value = slider.value;
        const badge = $('ctxValue-' + role);
        if (badge) badge.textContent = slider.value + ' tokens';
      });
      const applyRow = h('div', { className: 'row', style: 'margin-top:6px' }, [
        h('button', { className: 'small secondary', text: t('ctx.apply'), id: 'ctxApply-' + role }),
      ]);
      const applyButton = applyRow.firstChild;
      applyButton.addEventListener('click', function () {
        const tokens = Number(input.value);
        if (!Number.isFinite(tokens) || tokens < 4096 || tokens > 16384) {
          showToast(t('config.invalidCtx', 4096, 16384), 'error');
          return;
        }
        delete drafts[draftKey];
        action('setContext', { role: role, tokens: Math.round(tokens) });
      });
      field.appendChild(input);
      field.appendChild(slider);
      field.appendChild(applyRow);
      container.appendChild(field);
    }
  }

  function renderServices() {
    const container = $('servicesBody');
    if (!container) return;
    container.textContent = '';
    const services = state.services || {};
    const roles = ['autocomplete', 'chat'];
    for (const role of roles) {
      const status = services[role] || {};
      const row = h('div', { className: 'svc-row' });
      const dotClass = status.healthy ? 'dot ok' : status.pid ? 'dot warn' : 'dot';
      row.appendChild(h('span', { className: dotClass }));
      row.appendChild(h('span', { className: 'svc-name', text: role === 'autocomplete' ? t('svc.autocomplete') : t('svc.chat') }));
      let meta = '';
      if (status.healthy) {
        meta = t('status.running');
        if (status.model) meta += ' · ' + status.model;
        if (status.pid) meta += ' · pid ' + status.pid;
        meta += ' · :' + status.port;
      } else {
        meta = t('status.stopped');
      }
      row.appendChild(h('span', { className: 'svc-meta grow', title: meta, text: meta }));
      container.appendChild(row);
    }
    const startButton = $('btnStart');
    const stopButton = $('btnStop');
    const restartButton = $('btnRestartAc');
    const busy = Boolean(state.busy);
    const anyHealthy = roles.some(function (role) { return (services[role] || {}).healthy; });
    if (startButton) startButton.disabled = busy || anyHealthy;
    if (stopButton) stopButton.disabled = busy || !anyHealthy;
    if (restartButton) restartButton.disabled = busy || !(services.autocomplete || {}).healthy;
  }

  function renderMemory() {
    const memory = state.memory || {};
    const system = memory.system || {};
    const services = state.services || {};
    const running = Boolean(
      (services.autocomplete || {}).healthy || (services.chat || {}).healthy,
    );
    const stopped = state.mode !== 'local' && !running;
    const footprint = stopped ? 0 : memory.totalFootprintBytes || 0;
    const percent = stopped ? 0 : memory.percentOfSystem || 0;

    // The dashboard ("memory monitor" panel) keeps its original hero card.
    const big = $('memBig');
    const sub = $('memSub');
    const modelBar = $('memBar');
    const systemBar = $('memSystemBar');
    if (big) big.textContent = bytes(footprint);
    if (sub) {
      sub.textContent = stopped
        ? t('mem.stopped')
        : t('mem.localModel') + ' · ' + percent.toFixed(1) + '% / ' + bytes(system.totalBytes || 0);
    }
    if (modelBar) {
      modelBar.style.width = pct(percent) + '%';
      modelBar.className = percent >= 70 ? 'crit' : percent >= 40 ? 'warn' : '';
    }
    if (systemBar) {
      const usedPercent = system.percent || 0;
      systemBar.style.width = pct(usedPercent) + '%';
      systemBar.className = usedPercent >= 90 ? 'crit' : usedPercent >= 75 ? 'warn' : '';
    }
    const systemText = $('memSystemText');
    if (systemText) {
      systemText.textContent = t('panel.systemUsed') + ' ' + bytes(system.usedBytes || 0) + ' / ' + bytes(system.totalBytes || 0);
    }
    const heroNum = $('heroNum');
    const heroLabel = $('heroLabel');
    if (heroNum) heroNum.textContent = percent.toFixed(1) + '%';
    if (heroLabel) heroLabel.textContent = bytes(footprint) + ' / ' + bytes(system.totalBytes || 0);
    const heroFootprint = $('heroFootprint');
    if (heroFootprint) heroFootprint.textContent = bytes(footprint);
    const heroSystem = $('heroSystem');
    if (heroSystem) heroSystem.textContent = bytes(system.usedBytes || 0) + ' / ' + bytes(system.totalBytes || 0);
    const heroSwap = $('heroSwap');
    if (heroSwap) {
      heroSwap.textContent = system.swapUsedBytes ? bytes(system.swapUsedBytes) : '—';
    }
    const heroCpu = $('heroCpu');
    if (heroCpu) heroCpu.textContent = (system.cpuPercent || 0) + '%';
    drawSpark();

    // Sidebar section: system-used breakdown + local model donut/bars.
    const body = $('memoryBody');
    if (!body) return;
    body.textContent = '';
    document.querySelectorAll('#memScheme button').forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-scheme') === memoryScheme);
    });
    const data = computeMemorySlices(memory, stopped);
    body.appendChild(memoryScheme === 'pie' ? memoryPieView(data, memory) : memoryBarsView(data, memory));
  }

  function drawSpark() {
    const canvas = $('spark');
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 90;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, width, height);
    const history = (state.memoryHistory || []).map(function (sample) { return sample.totalFootprintBytes || 0; });
    const max = Math.max.apply(null, history.concat([1]));
    const style = getComputedStyle(document.body);
    const line = style.getPropertyValue('--vscode-button-background') || '#007acc';
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    history.forEach(function (value, index) {
      const x = history.length <= 1 ? 0 : (index / (history.length - 1)) * width;
      const y = height - 6 - (value / max) * (height - 12);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = line;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function renderProcesses() {
    const container = $('processesBody');
    if (!container) return;
    container.textContent = '';
    const processes = (state.memory && state.memory.processes) || [];
    if (processes.length === 0) {
      container.appendChild(h('div', { className: 'muted', text: t('panel.disabled') }));
      return;
    }
    for (const process of processes) {
      const card = h('div', { className: 'svc-card' });
      const title = h('div', { className: 'title' });
      title.appendChild(h('span', { className: process.alive ? 'dot ok' : 'dot' }));
      title.appendChild(h('span', { text: process.role === 'autocomplete' ? t('svc.autocomplete') : t('svc.chat') }));
      card.appendChild(title);
      card.appendChild(h('div', { className: 'model', text: process.model || (process.modelPath || t('model.none')) }));
      card.appendChild(h('div', { className: 'kv' }, [
        h('span', { className: 'k', text: t('panel.footprint') }),
        h('span', { text: process.footprintBytes ? bytes(process.footprintBytes) : '—' }),
      ]));
      card.appendChild(h('div', { className: 'kv' }, [
        h('span', { className: 'k', text: t('panel.pid') }),
        h('span', { text: process.pid ? String(process.pid) : '—' }),
      ]));
      card.appendChild(h('div', { className: 'kv' }, [
        h('span', { className: 'k', text: t('panel.port') }),
        h('span', { text: String(process.port || '') }),
      ]));
      card.appendChild(h('div', { className: 'kv' }, [
        h('span', { className: 'k', text: t('panel.started') }),
        h('span', { text: process.startedAt ? duration(Date.now() - process.startedAt) : '—' }),
      ]));
      const actions = h('div', { className: 'actions' });
      const restart = h('button', { className: 'small secondary', text: t('btn.restart') });
      restart.addEventListener('click', function () { action('restart', { role: process.role }); });
      actions.appendChild(restart);
      const stop = h('button', { className: 'small secondary', text: t('btn.stop') });
      stop.addEventListener('click', function () { action('stopServices', {}); });
      actions.appendChild(stop);
      card.appendChild(actions);
      container.appendChild(card);
    }
  }

  function renderFooter() {
    const info = $('runtimeInfo');
    if (!info) return;
    const config = state.config || {};
    info.textContent = '';
    const python = config.python || {};
    const parts = [];
    parts.push((python.importable ? '✓ ' : '✗ ') + 'Python: ' + (python.path || (i18n.lang === 'zh' ? '未检测到' : 'not found')));
    parts.push('Continue: ' + (config.continuePath || '—'));
    const text = parts.join('  ·  ');
    info.textContent = text;
    info.title = text;
  }

  function render() {
    if (!state) return;
    if (pointerDown || isFormFocused()) {
      scheduleRender();
      return;
    }
    renderModes();
    renderModels();
    renderContext();
    renderServices();
    renderMemory();
    renderProcesses();
    renderFooter();
    const busy = $('busy');
    if (busy) {
      if (state.busy) {
        busy.classList.remove('hidden');
        const label = busy.querySelector('span.label');
        if (label) label.textContent = state.busyText || t('msg.applying');
      } else {
        busy.classList.add('hidden');
      }
    }
    if (state.message && state.message.text && state.message.id && state.message.id !== lastMessageId) {
      lastMessageId = state.message.id;
      showToast(state.message.text, state.message.level);
    }
  }

  function bindStatic() {
    document.querySelectorAll('.mode').forEach(function (button) {
      button.addEventListener('click', function () {
        if (!state.busy) action('setMode', { mode: button.getAttribute('data-mode') });
      });
    });
    const bind = function (id, actionName, payload) {
      const element = $(id);
      if (!element) return;
      element.addEventListener('click', function () { action(actionName, payload || {}); });
    };
    bind('btnRescan', 'rescanModels');
    bind('btnStart', 'startServices');
    bind('btnStop', 'stopServices');
    bind('btnRestartAc', 'restart', { role: 'autocomplete' });
    bind('btnOpenMemory', 'openMemoryPanel');
    bind('btnSettings', 'openSettings');
    bind('btnLogs', 'openLogs');
    bind('btnContinueConfig', 'openContinueConfig');
    bind('btnRefresh', 'refresh');
    bind('btnTakeover', 'takeover');
    document.querySelectorAll('#memScheme button').forEach(function (button) {
      button.addEventListener('click', function () {
        setMemoryScheme(button.getAttribute('data-scheme'));
      });
    });
    window.addEventListener('message', function (event) {
      const data = event.data || {};
      if (data.type === 'state') {
        state = data.state;
        render();
      } else if (data.type === 'toast') {
        showToast(data.text, data.level);
      }
    });
    window.addEventListener('resize', drawSpark);
    // Never rebuild the DOM while a pointer is down or focus sits in a form
    // control: that would swallow the pending click / close the dropdown.
    document.addEventListener('pointerdown', function () { pointerDown = true; }, true);
    document.addEventListener('pointerup', function () {
      pointerDown = false;
      scheduleRender();
    }, true);
    document.addEventListener('focusout', function () {
      if (renderTimer) return;
      setTimeout(scheduleRender, 150);
    }, true);
    vscode.postMessage({ type: 'ready' });
  }

  bindStatic();
  render();
})();
`;

function escapeForInline(value) {
  return String(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * Build the HTML of one webview.
 * @param {{kind: 'sidebar'|'monitor', nonce: string, cspSource: string, state: object, i18n: object}} options
 */
function buildHtml(options) {
  const kind = options.kind === 'monitor' ? 'monitor' : 'sidebar';
  const nonce = options.nonce;
  const cspSource = options.cspSource;
  const bodyClass = kind === 'monitor' ? 'panel-view' : '';
  const i18nJson = JSON.stringify(options.i18n || { lang: 'en', dict: {} });
  const stateJson = JSON.stringify(options.state || {});
  const lang = (options.i18n && options.i18n.lang) || 'en';
  const title = kind === 'monitor' ? 'Local Model Memory' : 'AI Completion Switcher';

  const sidebarBody = `
    <div class="wrap">
      <div id="toast" class="toast hidden"></div>
      <div id="busy" class="busy hidden"><span class="spinner"></span><span class="label">${lang === 'zh' ? '正在应用…' : 'Applying…'}</span></div>
      <section>
        <div class="modes">
          <button class="mode" data-mode="copilot"><span class="icon">☁</span><span class="label" data-i18n="mode.copilot">${lang === 'zh' ? '云端' : 'Cloud'}</span></button>
          <button class="mode" data-mode="local"><span class="icon">⌂</span><span class="label" data-i18n="mode.local">${lang === 'zh' ? '本地' : 'Local'}</span></button>
          <button class="mode" data-mode="off"><span class="icon">⏻</span><span class="label" data-i18n="mode.off">${lang === 'zh' ? '关闭' : 'Off'}</span></button>
        </div>
      </section>
      <section class="section" id="modelsSection">
        <div class="sec-head"><h2>${lang === 'zh' ? '本地模型&服务状态' : 'Local models & service status'}</h2></div>
        <div id="modelsBody"></div>
        <div class="row" style="margin-top:8px;flex-wrap:wrap">
          <button class="small secondary" id="btnRescan">${lang === 'zh' ? '重新扫描' : 'Rescan'}</button>
          <span class="muted small" id="scanInfo"></span>
          <button class="link" id="btnTakeover" style="margin-left:auto">${lang === 'zh' ? '接管 launchd 服务' : 'Adopt launchd services'}</button>
        </div>
      </section>
      <section class="section" id="memorySection">
        <div class="sec-head">
          <h2>${lang === 'zh' ? '内存占用' : 'Memory usage'}</h2>
          <div class="seg" id="memScheme">
            <button type="button" data-scheme="bars" class="active">${lang === 'zh' ? '条状图' : 'Bars'}</button>
            <button type="button" data-scheme="pie">${lang === 'zh' ? '饼图' : 'Pie'}</button>
          </div>
        </div>
        <div id="memoryBody"></div>
        <div class="row" style="margin-top:6px">
          <button class="link" id="btnOpenMemory">${lang === 'zh' ? '详情 ›' : 'Details ›'}</button>
        </div>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '上下文长度' : 'Context length'}</h2>
        <div id="contextBody"></div>
      </section>
      <div class="footer">
        <button class="link" id="btnSettings">${lang === 'zh' ? '设置' : 'Settings'}</button>
        <button class="link" id="btnLogs">${lang === 'zh' ? '日志' : 'Logs'}</button>
        <button class="link" id="btnContinueConfig">Continue</button>
        <button class="link" id="btnRefresh">${lang === 'zh' ? '刷新' : 'Refresh'}</button>
      </div>
      <div class="muted" id="runtimeInfo" style="font-size:10px;overflow:hidden;text-overflow:ellipsis"></div>
    </div>`;

  const monitorBody = `
    <div class="wrap">
      <div id="toast" class="toast hidden"></div>
      <div id="busy" class="busy hidden"><span class="spinner"></span><span class="label">${lang === 'zh' ? '正在应用…' : 'Applying…'}</span></div>
      <section class="section">
        <div class="hero">
          <div>
            <div class="hero-num" id="heroNum">—</div>
            <div class="hero-label">${lang === 'zh' ? '本地模型内存 / 系统总内存' : 'Local model memory / system memory'}</div>
            <div class="hero-label" id="heroLabel"></div>
          </div>
          <div class="metrics">
            <div class="metric">
              <div class="kv"><span class="k">${lang === 'zh' ? '进程物理内存' : 'Process footprint'}</span><span id="heroFootprint">—</span></div>
            </div>
            <div class="metric">
              <div class="kv"><span class="k">${lang === 'zh' ? '系统已用' : 'System used'}</span><span id="heroSystem">—</span></div>
              <div class="bar"><div id="memSystemBar" style="width:0%"></div></div>
            </div>
            <div class="metric">
              <div class="kv"><span class="k">${lang === 'zh' ? 'Swap' : 'Swap'}</span><span id="heroSwap">—</span></div>
            </div>
            <div class="metric">
              <div class="kv"><span class="k">${lang === 'zh' ? '系统 CPU 负载' : 'CPU load'}</span><span id="heroCpu">—</span></div>
            </div>
          </div>
        </div>
        <div class="bar" style="margin-top:12px"><div id="memBar" style="width:0%"></div></div>
        <div class="legend" style="margin-top:4px"><span id="memSub"></span></div>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '最近 60 个采样' : 'Last 60 samples'}</h2>
        <canvas class="spark" id="spark"></canvas>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '服务进程' : 'Service processes'}</h2>
        <div class="grid2" id="processesBody"></div>
      </section>
      <section class="section">
        <div class="row" style="flex-wrap:wrap">
          <button class="small" id="btnStart">${lang === 'zh' ? '启动服务' : 'Start services'}</button>
          <button class="small secondary" id="btnStop">${lang === 'zh' ? '停止服务' : 'Stop services'}</button>
          <button class="small secondary" id="btnRestartAc">${lang === 'zh' ? '重启补全' : 'Restart completion'}</button>
          <button class="small secondary" id="btnRefresh">${lang === 'zh' ? '刷新' : 'Refresh'}</button>
        </div>
      </section>
    </div>`;

  const js = SHARED_JS
    .replace('__I18N__', escapeForInline(i18nJson))
    .replace('__KIND__', kind)
    .replace('__STATE__', escapeForInline(stateJson));

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>${SHARED_CSS}</style>
</head>
<body class="${bodyClass}">
${kind === 'monitor' ? monitorBody : sidebarBody}
<script nonce="${nonce}">${js}</script>
</body>
</html>`;
}

module.exports = { buildHtml };
