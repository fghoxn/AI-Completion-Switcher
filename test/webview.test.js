'use strict';
/**
 * Runs the sidebar's inline script against a tiny fake DOM to verify the
 * redesigned panels actually render (merged model/service cards, dual memory
 * schemes, per-service switches) without needing a real VS Code webview.
 */
const test = require('node:test');
const assert = require('assert');
const vm = require('vm');

const webview = require('../src/webview');

const I18N = {
  lang: 'zh',
  dict: {
    'mode.copilot': '云端', 'mode.local': '本地', 'mode.off': '关闭',
    'svc.autocomplete': '补全服务', 'svc.chat': '对话服务',
    'model.autocomplete': '补全模型', 'model.chat': '对话模型',
    'model.recommended': '推荐', 'model.none': '（未选择）',
    'model.noModels': '没有可用模型',
    'btn.start': '启动服务', 'btn.stop': '停止服务', 'btn.restart': '重启',
    'status.running': '运行中', 'status.loading': '加载中', 'status.offline': '未连接',
    'ctx.autocomplete': '补全上下文', 'ctx.chat': '对话上下文', 'ctx.apply': '应用',
    'config.invalidCtx': '请输入 {0}-{1}',
    'mem.systemUsedShort': '系统已用', 'mem.otherApps': '其他应用',
    'mem.firmware': '系统固件', 'mem.vscode': 'VS Code',
    'mem.vscodeBody': '本体组件占用', 'mem.vscodeModels': '本地模型占用', 'mem.localModel': '本地模型',
    'mem.noModels': '暂无运行中的本地模型', 'mem.modelsTotal': '本地模型总计', 'mem.free': '可用内存',
    'mem.chartHint': '内存拆分（估算，以系统总量为基数）', 'mem.stopped': '本地服务已停止',
    'panel.systemUsed': '系统已用内存', 'msg.scanning': '扫描中…',
  },
};

const GB = 1024 ** 3;

function makeState() {
  return {
    mode: 'local',
    busy: false,
    models: [{
      id: '/models/qwen2.5-coder-3b-4bit', name: 'Qwen2.5-Coder-3B-Instruct-4bit',
      format: 'mlx', startable: true, paramsLabel: '3B', quant: '4bit', contextLength: 32768,
    }],
    selected: { autocomplete: '/models/qwen2.5-coder-3b-4bit', chat: '/models/qwen2.5-coder-3b-4bit' },
    recommended: {
      autocomplete: { id: '/models/qwen2.5-coder-3b-4bit' },
      chat: { id: '/models/qwen2.5-coder-3b-4bit' },
    },
    services: {
      autocomplete: { healthy: true, model: 'qwen2.5-coder-3b', pid: 4242, port: 1235 },
      chat: { healthy: false, model: null, pid: null, port: 1234 },
    },
    scan: { scannedAt: Date.now() },
    config: { context: { autocomplete: 8192, chat: 8192 } },
    memoryHistory: [],
    memory: {
      totalFootprintBytes: 2 * GB,
      percentOfSystem: 12.5,
      system: {
        totalBytes: 16 * GB, usedBytes: 10 * GB, wiredBytes: 3 * GB,
        percent: 62.5, swapUsedBytes: 1 * GB, cpuPercent: 12,
      },
      breakdown: {
        usedBytes: 10 * GB, totalBytes: 16 * GB, modelsBytes: 2 * GB, vscodeBytes: 3 * GB,
        vscodeTotalBytes: 5 * GB, firmwareBytes: 1 * GB, otherBytes: 4 * GB, accountedBytes: 6 * GB,
      },
      modelSlices: [
        { role: 'autocomplete', bytes: 1.5 * GB, model: 'qwen2.5-coder-3b', alive: true },
        { role: 'chat', bytes: 0.5 * GB, model: 'gemma', alive: true },
      ],
      processes: [
        { role: 'autocomplete', pid: 4242, port: 1235, alive: true, model: 'qwen2.5-coder-3b', footprintBytes: 1.5 * GB, startedAt: Date.now() - 60000 },
        { role: 'chat', pid: null, port: 1234, alive: false, model: 'gemma', footprintBytes: 0.5 * GB, startedAt: null },
      ],
    },
  };
}

function node(tag) {
  const self = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    childNodes: [],
    style: {},
    attrs: {},
    className: '',
    _text: '',
    _html: '',
    disabled: false,
    value: '',
    listeners: {},
    appendChild(child) { self.children.push(child); self.childNodes.push(child); child.parentNode = self; return child; },
    setAttribute(key, value) { self.attrs[key] = String(value); if (key === 'class') self.className = String(value); if (key === 'id') self.id = String(value); },
    getAttribute(key) { return Object.prototype.hasOwnProperty.call(self.attrs, key) ? self.attrs[key] : null; },
    removeAttribute(key) { delete self.attrs[key]; },
    addEventListener(type, handler) { (self.listeners[type] = self.listeners[type] || []).push(handler); },
    removeEventListener() {},
    getContext() { return null; },
    clientWidth: 0,
    clientHeight: 0,
    get firstChild() { return self.children[0] || null; },
    get textContent() { return self._text; },
    set textContent(value) { self._text = String(value); self.children = []; self.childNodes = []; },
    get innerHTML() { return self._html; },
    set innerHTML(value) { self._html = String(value); self.children = []; },
    classList: {
      add(name) { if (self.className.split(' ').indexOf(name) === -1) self.className = (self.className + ' ' + name).trim(); },
      remove(name) { self.className = self.className.split(' ').filter((item) => item && item !== name).join(' '); },
      contains(name) { return self.className.split(' ').indexOf(name) !== -1; },
      toggle(name, force) {
        const on = force === undefined ? !self.classList.contains(name) : Boolean(force);
        if (on) self.classList.add(name); else self.classList.remove(name);
        return on;
      },
    },
    click() { (self.listeners.click || []).forEach((handler) => handler({ preventDefault() {}, stopPropagation() {} })); },
    dispatch(type) { (self.listeners[type] || []).forEach((handler) => handler({ preventDefault() {}, stopPropagation() {} })); },
  };
  return self;
}

function flattenText(target) {
  let text = target._text || '';
  for (const child of target.children || []) {
    if (child.nodeType === 3) text += child.textContent || '';
    else text += flattenText(child);
  }
  return text;
}

function descendants(target, predicate, out) {
  out = out || [];
  for (const child of target.children || []) {
    if (predicate(child)) out.push(child);
    descendants(child, predicate, out);
  }
  return out;
}

function runSidebar(state) {
  const html = webview.buildHtml({ kind: 'sidebar', nonce: 'abc123', cspSource: 'vscode-resource:', state: state, i18n: I18N });
  const match = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
  assert.ok(match, 'sidebar html has inline script');

  const ids = {};
  const byId = (id) => {
    if (!ids[id]) ids[id] = node('div');
    return ids[id];
  };
  const modeButtons = ['copilot', 'local', 'off'].map((mode) => {
    const button = node('button');
    button.setAttribute('data-mode', mode);
    return button;
  });
  const schemeButtons = ['bars', 'pie'].map((scheme) => {
    const button = node('button');
    button.setAttribute('data-scheme', scheme);
    return button;
  });
  const document = {
    activeElement: null,
    getElementById: (id) => byId(id),
    createElement: (tag) => node(tag),
    createElementNS: (ns, tag) => node(tag),
    querySelectorAll(selector) {
      if (selector === '.mode') return modeButtons;
      if (selector === '#memScheme button') return schemeButtons;
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
    body: node('body'),
    documentElement: node('html'),
  };
  const posted = [];
  const sandbox = {
    document,
    window: { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, getComputedStyle: () => ({ getPropertyValue: () => '#0a84ff' }) },
    acquireVsCodeApi: () => ({ postMessage: (message) => posted.push(message), getState: () => null, setState() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '#0a84ff' }),
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    console,
    Math,
    JSON,
    Date,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Boolean,
    parseInt,
    parseFloat,
  };
  vm.runInNewContext(match[1], sandbox);
  return { ids, modeButtons, schemeButtons, posted };
}

test('sidebar renders merged model/service cards with per-service switches', () => {
  const { ids, posted } = runSidebar(makeState());
  const cards = descendants(byIdSafe(ids, 'modelsBody'), (item) => item.className.split(' ').indexOf('model-card') !== -1);
  assert.strictEqual(cards.length, 2, 'one card per service');
  const switches = descendants(byIdSafe(ids, 'modelsBody'), (item) => item.className.split(' ').indexOf('switch') !== -1);
  assert.strictEqual(switches.length, 2, 'two switches');
  assert.strictEqual(switches[0].getAttribute('aria-checked'), 'true');
  assert.strictEqual(switches[1].getAttribute('aria-checked'), 'false');
  const text = flattenText(byIdSafe(ids, 'modelsBody'));
  assert.ok(text.indexOf('补全服务') !== -1 && text.indexOf('对话服务') !== -1);
  assert.ok(text.indexOf('补全服务运行中') !== -1, 'status pill follows the service name');
  assert.ok(text.indexOf('对话服务未连接') !== -1, 'stopped service shows not-connected status');
  assert.ok(text.indexOf('（运行中）') === -1, 'status text has no parentheses');
  const pills = descendants(byIdSafe(ids, 'modelsBody'), (item) => item.className === 'status-pill');
  assert.strictEqual(pills.length, 2, 'one status pill per card');
  assert.ok(descendants(pills[0], (item) => item.className === 'dot ok').length === 1, 'healthy dot inside pill');
  assert.ok(descendants(pills[1], (item) => item.className === 'dot').length === 1, 'idle dot inside pill');
  const restartButtons = descendants(byIdSafe(ids, 'modelsBody'), (item) => item.tagName === 'BUTTON' && (item.textContent || '').indexOf('重启') !== -1);
  assert.ok(restartButtons.length >= 2, 'restart button moved into the card header');

  // Toggling the stopped chat service asks the extension to start it.
  switches[1].click();
  const toggleMessage = posted.find((message) => message.type === 'action' && message.action === 'startService');
  assert.ok(toggleMessage, 'startService message posted');
  assert.strictEqual(toggleMessage.payload.role, 'chat');
  switches[0].click();
  const stopMessage = posted.find((message) => message.type === 'action' && message.action === 'stopService');
  assert.ok(stopMessage, 'stopService message posted for a healthy service');
  assert.strictEqual(stopMessage.payload.role, 'autocomplete');
});

test('memory panel renders bars breakdown and switches to pie scheme', () => {
  const { ids, schemeButtons, posted } = runSidebar(makeState());
  const memoryBody = byIdSafe(ids, 'memoryBody');
  let text = flattenText(memoryBody);
  assert.ok(text.indexOf('系统已用') !== -1);
  // Percentages are relative to the system total (16 GB); the firmware board is gone,
  // its share is folded into "other apps" (5 GB = 4 GB other + 1 GB firmware).
  assert.ok(text.indexOf('系统固件') === -1, 'firmware board removed');
  assert.ok(text.indexOf('其他应用') !== -1);
  assert.ok(text.indexOf('VS Code') !== -1);
  assert.ok(text.indexOf('本体组件占用') !== -1);
  assert.ok(text.indexOf('本地模型占用') !== -1);
  assert.ok(text.indexOf('可用内存') !== -1);
  assert.strictEqual(text.split('31.3% · 5.00 GB').length - 1, 2, 'other apps and VS Code total = 5/16');
  assert.ok(text.indexOf('18.8% · 3.00 GB') !== -1, 'VS Code body = 3/16');
  assert.ok(text.indexOf('12.5% · 2.00 GB') !== -1, 'local models = 2/16');
  assert.ok(text.indexOf('37.5% · 6.00 GB') !== -1, 'free = 6/16');
  const chips = descendants(memoryBody, (item) => item.className === 'chip');
  const colors = chips.map((chip) => chip.style.background);
  assert.ok(colors.indexOf('#658ae4') !== -1, 'VS Code body block is #658AE4');
  assert.ok(colors.indexOf('#28314e') !== -1, 'local models overlay #28314E');
  assert.ok(colors.indexOf('#800020') !== -1, 'other apps block is burgundy #800020');
  assert.ok(colors.some((color) => color.indexOf('rgba(128,128,128,.35)') !== -1), 'free block uses the grey shown when completion is off');
  assert.ok(text.indexOf('VS Code') < text.indexOf('其他应用'), 'other apps moved right of VS Code');
  assert.ok(text.indexOf('本地模型占用') < text.indexOf('其他应用'), 'models overlay sits inside the VS Code block');
  assert.ok(text.indexOf('其他应用') < text.indexOf('可用内存'), 'free block stays last');
  assert.ok(text.indexOf('75.0% · 1.50 GB') !== -1, 'completion model share of local models');
  assert.ok(text.indexOf('25.0% · 512.0 MB') !== -1, 'chat model share of local models');
  const stackBars = descendants(memoryBody, (item) => item.className.indexOf('stackbar') !== -1);
  assert.strictEqual(stackBars.length, 2, 'system bar + local model slim bar');
  const mainBar = stackBars[0];
  assert.strictEqual(mainBar.children.length, 3, 'three outer-bordered blocks: VS Code / other apps / free');
  assert.strictEqual(mainBar.children[0].style.width, '31.25%', 'VS Code block first');
  assert.strictEqual(mainBar.children[0].children.length, 2, 'VS Code block keeps body + models parts side by side');
  assert.strictEqual(mainBar.children[0].children[0].style.width, '60.00%', 'body share inside VS Code block');
  assert.strictEqual(mainBar.children[0].children[1].style.width, '40.00%', 'models share inside VS Code block');
  assert.strictEqual(mainBar.children[1].style.width, '31.25%', 'other apps block second');
  assert.strictEqual(mainBar.children[1].children[0].style.width, '100.00%', 'single segment inside other apps block');
  assert.strictEqual(mainBar.children[2].style.width, '37.50%', 'free block last');
  assert.strictEqual(mainBar.children[2].children[0].style.width, '100.00%', 'single segment inside free block');
  const barsChips = descendants(memoryBody, (item) => item.className === 'chip');
  const barColors = barsChips.map((chip) => chip.style.background);
  assert.ok(barColors.indexOf('#f6c12c') !== -1, 'completion model uses #F6C12C');
  assert.ok(barColors.indexOf('#063c85') !== -1, 'chat model uses #063C85');

  // Switch to the pie scheme: one merged donut (system + local models) + legend.
  const postedBefore = posted.length;
  schemeButtons[1].click();
  text = flattenText(memoryBody);
  const pies = descendants(memoryBody, (item) => item.className === 'pie');
  assert.strictEqual(pies.length, 2, 'merged system pie + local models pie');
  assert.ok(text.indexOf('本地模型总计') !== -1, 'local models donut title');
  assert.ok(text.indexOf('10.00 GB') !== -1, 'used memory shown in the donut center');
  assert.ok(text.indexOf('系统已用 · 63%') !== -1);
  assert.ok(text.indexOf('可用内存') !== -1);
  const centers = descendants(memoryBody, (item) => (item.className || '').indexOf('pie-center') !== -1);
  assert.ok(centers.length >= 1);
  const glassLines = descendants(pies[0], (item) => item.tagName === 'LINE');
  assert.strictEqual(glassLines.length, 3, 'thin external separators between the four slices');
  assert.ok(glassLines.every((line) => line.style.stroke.indexOf('editor-background') !== -1), 'separators match the background');
  const localLines = descendants(pies[1], (item) => item.tagName === 'LINE');
  assert.strictEqual(localLines.length, 2, 'local models pie separates the two slices and the closing seam');
  const rims = descendants(pies[0], (item) => item.tagName === 'CIRCLE');
  assert.strictEqual(rims.length, 5, 'track + four slices, no extra rims');
  assert.strictEqual(posted.length, postedBefore, 'scheme switching is local, no message sent');
});

function byIdSafe(ids, id) {
  assert.ok(ids[id], `#${id} rendered`);
  return ids[id];
}
