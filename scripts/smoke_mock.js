'use strict';
/**
 * Headless smoke test: run the real extension.js against a mock `vscode` module.
 * Verifies activation, command registration, sidebar HTML, dashboard HTML and
 * the webview message protocol without starting any real service.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const assert = require('assert');

const store = {
  'completionSwitcher.memory.sampleIntervalMs': 2000,
  'completionSwitcher.autocomplete.contextLength': 8192,
  'completionSwitcher.chat.contextLength': 8192,
};
const globalState = new Map();
const commands = new Map();
const outputLines = [];
let outputChannel;
let statusBar;
let panel = null;
const warnings = [];

function getConfig(section) {
  return {
    get(key, fallback) {
      const full = section ? `${section}.${key}` : key;
      return Object.prototype.hasOwnProperty.call(store, full) ? store[full] : fallback;
    },
    async update(key, value) {
      const full = section ? `${section}.${key}` : key;
      store[full] = value;
    },
    has() {
      return true;
    },
    inspect() {
      return { globalValue: undefined, workspaceValue: undefined };
    },
  };
}

const vscodeMock = {
  version: '1.149.1',
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ViewColumn: { Active: -1, One: 1 },
  Uri: { file: (file) => ({ fsPath: file, toString: () => `file://${file}`, scheme: 'file' }) },
  Disposable: class {
    constructor(fn) {
      this.fn = fn;
    }
    dispose() {
      if (this.fn) this.fn();
    }
  },
  window: {
    createOutputChannel(name) {
      outputChannel = {
        name,
        appendLine: (line) => outputLines.push(line),
        append: (line) => outputLines.push(line),
        show() {},
        dispose() {},
        clear() {},
      };
      return outputChannel;
    },
    createStatusBarItem(alignment, priority) {
      statusBar = { alignment, priority, text: '', tooltip: '', command: '', shown: false, show() { this.shown = true; }, hide() { this.shown = false; }, dispose() {} };
      return statusBar;
    },
    registerWebviewViewProvider(id, provider) {
      vscodeMock.__sidebarProvider = provider;
      vscodeMock.__sidebarId = id;
      return { dispose() {} };
    },
    createWebviewPanel(id, title) {
      const handlers = [];
      panel = {
        id,
        title,
        handlers,
        webview: {
          html: '',
          cspSource: 'vscode-resource:',
          asWebviewUri: (uri) => uri,
          onDidReceiveMessage: (handler) => {
            handlers.push(handler);
            return { dispose() {} };
          },
          postMessage: async () => true,
        },
        onDidDispose: () => ({ dispose() {} }),
        onDidChangeViewState: () => ({ dispose() {} }),
        reveal() {},
        dispose() {},
      };
      return panel;
    },
    showQuickPick: async () => undefined,
    showInputBox: async () => undefined,
    showInformationMessage: async () => undefined,
    showWarningMessage: async (message) => {
      warnings.push(message);
      return undefined;
    },
    showErrorMessage: async (message) => {
      warnings.push(message);
      return undefined;
    },
    showTextDocument: async () => undefined,
  },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: getConfig,
    onDidChangeConfiguration: () => ({ dispose() {} }),
    openTextDocument: async (uri) => ({ uri, getText: () => '' }),
    fs: {},
  },
  commands: {
    registerCommand(id, handler) {
      commands.set(id, handler);
      return { dispose: () => commands.delete(id) };
    },
    async executeCommand(id, ...args) {
      const handler = commands.get(id);
      if (!handler) throw new Error(`command not found: ${id}`);
      return handler(...args);
    },
    async getCommands() {
      return [...commands.keys()];
    },
  },
  extensions: {
    getExtension() {
      return undefined;
    },
  },
  env: { language: 'zh-cn', openExternal: async () => true },
  l10n: undefined,
};

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'vscode') {
    return vscodeMock;
  }
  return originalLoad.call(this, request, parent, isMain);
};

async function main() {
  const extension = require('../extension.js');
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-smoke-'));
  const context = {
    subscriptions: [],
    extensionPath: path.resolve(__dirname, '..'),
    globalStorageUri: { fsPath: path.join(storage, 'global') },
    storageUri: { fsPath: path.join(storage, 'storage') },
    logUri: { fsPath: path.join(storage, 'log') },
    globalState: {
      get: (key, fallback) => (globalState.has(key) ? globalState.get(key) : fallback),
      update: async (key, value) => globalState.set(key, value),
      keys: () => [...globalState.keys()],
    },
    workspaceState: {
      get: (key, fallback) => fallback,
      update: async () => undefined,
    },
  };

  await extension.activate(context);

  assert.ok(outputChannel, 'output channel created');
  assert.ok(statusBar, 'status bar created');
  assert.ok(statusBar.shown, 'status bar shown');
  assert.ok(/\$\(.*\)/.test(statusBar.text), 'status bar has icon');

  const expected = [
    'openPanel',
    'quickPick',
    'useCopilot',
    'useLocal',
    'turnOff',
    'refresh',
    'selectAutocompleteModel',
    'selectChatModel',
    'rescanModels',
    'startServices',
    'stopServices',
    'restartAutocomplete',
    'openMemoryPanel',
    'openLogs',
    'openContinueConfig',
    'openSettings',
    'takeoverServices',
  ];
  for (const name of expected) {
    assert.ok(commands.has(`completionSwitcher.${name}`), `command registered: ${name}`);
  }

  const provider = vscodeMock.__sidebarProvider;
  assert.ok(provider, 'sidebar provider registered');
  const webview = { html: '', cspSource: 'vscode-resource:', asWebviewUri: (u) => u, onDidReceiveMessage: (h) => { webview.__handler = h; return { dispose() {} }; }, postMessage: async () => true };
  await provider.resolveWebviewView({ webview, onDidDispose: () => ({ dispose() {} }) }, { subscriptions: [] }, {});
  assert.ok(webview.html.includes('云端'), 'sidebar HTML rendered');
  assert.ok(webview.html.includes('Content-Security-Policy'), 'sidebar has CSP');
  assert.ok(webview.html.includes('本地模型&服务状态'), 'merged models & services section rendered');
  assert.ok(webview.html.includes('memoryBody'), 'memory chart container rendered');
  assert.ok(webview.html.includes('data-scheme="pie"'), 'memory scheme toggle rendered');
  assert.ok(webview.html.includes('memoryPieView'), 'pie chart renderer present');
  assert.ok(webview.html.includes('本体组件占用') && webview.html.includes('可用内存'), 'memory legend has VS Code body + free');
  assert.ok(webview.html.includes('#f6c12c') && webview.html.includes('#063c85'), 'local models use the requested two colors');
  assert.ok(webview.html.includes('#658ae4') && webview.html.includes('#800020') && webview.html.includes('#28314e'), 'system chart uses the requested three colors');
  assert.ok(webview.html.includes('status-pill'), 'inline service status rendered');
  assert.ok(webview.html.includes('computeMemorySlices'), 'memory breakdown renderer present');
  assert.ok(webview.html.includes('class="switch"') === false, 'switch DOM is rendered by JS, not static HTML');

  // Dashboard via the real command handler.
  await commands.get('completionSwitcher.openMemoryPanel')();
  assert.ok(panel, 'monitor panel created');
  assert.ok(panel.webview.html.includes('内存'), 'monitor HTML rendered');

  // Webview protocol smoke: ready + refresh should not throw.
  if (webview.__handler) {
    await webview.__handler({ type: 'ready' });
    await webview.__handler({ type: 'action', action: 'refresh' });
  }

  // Logs command must produce output without a real service.
  await commands.get('completionSwitcher.openLogs')();
  assert.ok(outputLines.length > 0, 'output channel has logs after openLogs');

  // The embedded client script must parse (catches syntax errors in SHARED_JS)
  // and must defer renders while the user is interacting with form controls.
  for (const [label, html] of [['sidebar', webview.html], ['monitor', panel.webview.html]]) {
    const match = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
    assert.ok(match, `${label} has an inline script`);
    new Function(match[1]); // parse-only; never executed headlessly
    assert.ok(match[1].includes('isFormFocused'), `${label} defers renders while a form control is focused`);
    assert.ok(match[1].includes('memoryScheme'), `${label} keeps the memory scheme toggle`);
  }

  extension.deactivate();
  console.log('SMOKE OK');
  console.log('mode:', globalState.get('completionSwitcher.mode'));
  console.log('statusBar:', statusBar.text);
  console.log('commands:', commands.size);
  console.log('output lines:', outputLines.length);
  if (warnings.length) console.log('warnings:', warnings);
}

main().catch((error) => {
  console.error('SMOKE FAILED:', error);
  process.exit(1);
});
