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
    for (const role of ['autocomplete', 'chat']) {
      const field = h('div', { className: 'field' });
      const labelRow = h('div', { className: 'field-label' }, [
        h('span', { text: role === 'autocomplete' ? t('model.autocomplete') : t('model.chat') }),
      ]);
      const recommended = state.recommended && state.recommended[role];
      const draftKey = 'model:' + role;
      const pendingModel = drafts[draftKey];
      if (pendingModel && state.selected && state.selected[role] === pendingModel) {
        delete drafts[draftKey];
      }
      const selected = pendingModel || (state.selected ? state.selected[role] : null);
      if (recommended && recommended.id === selected) {
        labelRow.appendChild(h('span', { className: 'badge good', text: t('model.recommended') }));
      }
      field.appendChild(labelRow);
      field.appendChild(buildSelect(role, selected));
      container.appendChild(field);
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
        <h2>${lang === 'zh' ? '本地模型' : 'Local models'}</h2>
        <div id="modelsBody"></div>
        <div class="row" style="margin-top:6px">
          <button class="small secondary" id="btnRescan">${lang === 'zh' ? '重新扫描' : 'Rescan'}</button>
          <span class="muted small" id="scanInfo"></span>
        </div>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '上下文长度' : 'Context length'}</h2>
        <div id="contextBody"></div>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '服务状态' : 'Services'}</h2>
        <div class="svc" id="servicesBody"></div>
        <div class="row" style="margin-top:8px;flex-wrap:wrap">
          <button class="small" id="btnStart">${lang === 'zh' ? '启动' : 'Start'}</button>
          <button class="small secondary" id="btnStop">${lang === 'zh' ? '停止' : 'Stop'}</button>
          <button class="small secondary" id="btnRestartAc">${lang === 'zh' ? '重启补全' : 'Restart completion'}</button>
        </div>
        <div class="row" style="margin-top:6px">
          <button class="link" id="btnTakeover">${lang === 'zh' ? '接管 launchd 服务' : 'Adopt launchd services'}</button>
        </div>
      </section>
      <section class="section">
        <h2>${lang === 'zh' ? '内存占用' : 'Memory usage'}</h2>
        <div class="gauge">
          <div class="spread">
            <span class="mem-big" id="memBig">—</span>
            <button class="link" id="btnOpenMemory">${lang === 'zh' ? '详情 ›' : 'Details ›'}</button>
          </div>
          <div class="bar"><div id="memBar" style="width:0%"></div></div>
          <div class="mem-sub" id="memSub"></div>
          <div class="bar" title="system"><div id="memSystemBar" style="width:0%"></div></div>
          <div class="legend"><span id="memSystemText"></span></div>
        </div>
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
