'use strict';

/**
 * AI Completion Switcher — entry point.
 *
 * Three completion sources: cloud (GitHub Copilot), local (MLX / OpenAI
 * compatible servers managed by this extension) and off. Everything is
 * configured through settings, so the same VSIX works on any machine.
 */

const fs = require('fs');
const path = require('path');

const vscode = require('vscode');

const util = require('./src/util');
const models = require('./src/models');
const continueConfig = require('./src/continueConfig');
const service = require('./src/service');
const memory = require('./src/memory');
const strings = require('./src/strings');
const webview = require('./src/webview');

const { t } = strings;

const MODE_KEY = 'completionSwitcher.mode';
const SELECTED_KEY = 'completionSwitcher.selected';
const MODELS_CACHE_KEY = 'completionSwitcher.modelsCache';

const MODES = ['copilot', 'local', 'off'];
const ROLE_LABEL = {
  autocomplete: () => t('svc.autocomplete'),
  chat: () => t('svc.chat'),
};

function randomNonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let index = 0; index < 32; index += 1) {
    nonce += chars[Math.floor(Math.random() * chars.length)];
  }
  return nonce;
}

class SidebarProvider {
  constructor(controller) {
    this.controller = controller;
    this.view = null;
  }

  async resolveWebviewView(webviewView) {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [],
    };
    const nonce = randomNonce();
    const state = await this.controller.buildState();
    this.controller.rememberState(state);
    webviewView.webview.html = webview.buildHtml({
      kind: 'sidebar',
      nonce,
      cspSource: webviewView.webview.cspSource,
      state,
      i18n: strings.allStrings(),
    });
    webviewView.webview.onDidReceiveMessage((message) =>
      this.controller.handleMessage(message, 'sidebar'),
    );
    webviewView.onDidDispose(() => {
      this.view = null;
    });
  }

  postState(state) {
    if (!this.view) {
      return;
    }
    const posted = this.view.webview.postMessage({ type: 'state', state });
    if (posted && posted.then) {
      posted.then(undefined, () => {});
    }
  }
}

class Controller {
  constructor(context) {
    this.context = context;
    this.mode = 'copilot';
    this.selected = { autocomplete: null, chat: null };
    this.scan = {
      scannedAt: 0,
      roots: [],
      models: [],
      errors: [],
      recommended: { autocomplete: null, chat: null },
    };
    this.services = null;
    this.servicesAt = 0;
    this.memoryOverride = null;
    this.busy = null;
    this.busyText = '';
    this.messageSeq = 0;
    this.message = null;
    this.lastState = null;
    this.copilotDetected = false;
    this.pythonCache = { key: null, value: null, at: 0 };
    this.sidebar = null;
    this.monitor = null;
    this.statusItem = null;
    this.sampler = null;
    this.pushing = false;
    this.pushQueued = null;
    this.doingConfigChange = false;
    this.disposables = [];

    this.output = vscode.window.createOutputChannel('AI Completion Switcher');
    this.logDir = path.join(context.globalStorageUri.fsPath, 'logs');
    this.stateFile = path.join(context.globalStorageUri.fsPath, 'services.json');
    this.manager = new service.ServiceManager({
      stateFile: this.stateFile,
      logDir: this.logDir,
      getConfig: () => this.getConfig(),
      log: (line) => this.log(line),
    });
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async activate() {
    const context = this.context;
    try {
      await util.mkdirp(this.logDir);
    } catch (error) {
      this.log(`cannot create log dir: ${error.message}`);
    }

    this.mode = MODES.includes(context.globalState.get(MODE_KEY, 'copilot'))
      ? context.globalState.get(MODE_KEY, 'copilot')
      : 'copilot';
    const savedSelection = context.globalState.get(SELECTED_KEY, null);
    if (savedSelection && typeof savedSelection === 'object') {
      this.selected = {
        autocomplete: savedSelection.autocomplete || null,
        chat: savedSelection.chat || null,
      };
    }
    const cache = context.globalState.get(MODELS_CACHE_KEY, null);
    if (cache && Array.isArray(cache.models) && cache.models.length > 0) {
      this.scan = {
        ...this.scan,
        scannedAt: cache.scannedAt || 0,
        models: cache.models,
        recommended: this.recomputeRecommendation(cache.models),
      };
    }

    this.copilotDetected = this.detectCopilot();
    this.statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.statusItem.command = 'completionSwitcher.quickPick';
    this.sidebar = new SidebarProvider(this);

    this.sampler = new memory.MemorySampler({
      intervalMs: vscode.workspace
        .getConfiguration('completionSwitcher')
        .get('memory.sampleIntervalMs', 2000),
      statusProvider: () => this.getServices(),
    });
    this.disposables.push(this.sampler.onSample((sample) => this.onMemorySample(sample)));

    this.registerCommands();
    this.disposables.push(
      vscode.window.registerWebviewViewProvider('completionSwitcher.view', this.sidebar, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => this.onConfigChange(event)),
    );
    this.disposables.push(this.output);

    this.updateStatusBar();
    this.pushState();

    if (this.mode === 'local') {
      this.activateLocalServices();
    } else {
      this.cleanupOnActivate();
    }
  }

  deactivate() {
    if (this.sampler) {
      this.sampler.stop();
    }
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch {
        // ignore
      }
    }
    this.disposables = [];
  }

  async cleanupOnActivate() {
    const config = this.getConfig();
    if (config.stopServicesOnLeave === false || config.serviceMode === 'external') {
      return;
    }
    // A previous session (or a legacy launchd agent) may have left model
    // servers running while the editor sits in cloud/off mode, pinning RAM.
    // Clean them up in the background so activation stays fast.
    setTimeout(() => {
      this.manager
        .stopAll()
        .then(async () => {
          this.services = null;
          this.servicesPromise = null;
          this.memoryOverride = await this.sampler.sample().catch(() => null);
          await this.pushState();
        })
        .catch((error) => this.log(`启动清理失败：${error.message}`));
    }, 1500);
  }

  async activateLocalServices() {
    this.startSampler();
    const config = this.getConfig();
    try {
      await this.ensureModelSelection(config);
      if (config.autostartOnActivate) {
        await this.ensureLocalServices(config);
        this.log('services started on activation');
      }
      await this.syncContinue(config);
    } catch (error) {
      this.log(`activation local bootstrap failed: ${error.message}`);
      this.setMessage(error.message, 'warn');
    }
    this.pushState();
  }

  // -------------------------------------------------------------------------
  // Settings / config
  // -------------------------------------------------------------------------

  getConfig() {
    const config = vscode.workspace.getConfiguration('completionSwitcher');
    const ports = {
      autocomplete: config.get('autocomplete.port', 1235),
      chat: config.get('chat.port', 1234),
    };
    const apiBases = {
      autocomplete: this.baseUrlFor(
        config.get('autocomplete.apiBase', ''),
        ports.autocomplete,
      ),
      chat: this.baseUrlFor(config.get('chat.apiBase', ''), ports.chat),
    };
    const context = {
      autocomplete: continueConfig.normalizeContext(
        config.get('autocomplete.contextLength', 8192),
        8192,
      ),
      chat: continueConfig.normalizeContext(config.get('chat.contextLength', 8192), 8192),
    };
    return {
      serviceMode: config.get('service.mode', 'managed'),
      pythonPath: config.get('pythonPath', '') || '',
      python: this.resolvePython(config.get('pythonPath', '') || ''),
      extraArgs: config.get('service.extraArgs', []) || [],
      startCommand: config.get('service.startCommand', '') || '',
      stopCommand: config.get('service.stopCommand', '') || '',
      autostartOnActivate: config.get('autostartOnActivate', true),
      stopServicesOnLeave: config.get('stopServicesOnLeave', true),
      ports,
      apiBases,
      context,
      chatEnabled: config.get('chat.autoStart', true),
      continuePath: this.continueConfigPath(),
      continueSync: config.get('continue.syncOnSwitch', true),
      legacyEndpoint: config.get('continue.legacyCompletionsEndpoint', true),
      modelRoots: config.get('modelRoots', models.DEFAULT_ROOTS),
      memoryIntervalMs: config.get('memory.sampleIntervalMs', 2000),
    };
  }

  baseUrlFor(custom, port) {
    const value = String(custom || '').trim().replace(/\/+$/, '');
    if (value) {
      return value;
    }
    return `http://127.0.0.1:${port}/v1`;
  }

  continueConfigPath() {
    const configured = vscode.workspace
      .getConfiguration('completionSwitcher')
      .get('continue.configPath', '~/.continue/config.yaml');
    return util.expandHome(String(configured || ''));
  }

  resolvePython(explicitPath) {
    const now = Date.now();
    if (this.pythonCache.key === explicitPath && now - this.pythonCache.at < 10 * 60 * 1000) {
      return this.pythonCache.value;
    }
    let value;
    try {
      value = util.resolvePython(explicitPath, vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
        ? vscode.workspace.workspaceFolders[0].uri.fsPath
        : null);
    } catch (error) {
      this.log(`resolvePython failed: ${error.message}`);
      value = { path: null, importable: false, tried: [], reason: error.message };
    }
    this.pythonCache = { key: explicitPath, value, at: now };
    return value;
  }

  invalidatePythonCache() {
    this.pythonCache = { key: null, value: null, at: 0 };
  }

  async updateSetting(section, key, value, target = vscode.ConfigurationTarget.Global) {
    const config = vscode.workspace.getConfiguration(section);
    const current = config.get(key);
    if (JSON.stringify(current) === JSON.stringify(value)) {
      return false;
    }
    await config.update(key, value, target);
    return true;
  }

  detectCopilot() {
    const ids = ['GitHub.copilot', 'GitHub.copilot-chat', 'github.copilot'];
    return ids.some((id) => {
      try {
        return Boolean(vscode.extensions.getExtension(id));
      } catch {
        return false;
      }
    });
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  recomputeRecommendation(scanModels) {
    const result = { autocomplete: null, chat: null };
    for (const role of ['autocomplete', 'chat']) {
      const candidates = scanModels
        .filter((model) => model.startable)
        .sort((left, right) => {
          const leftScore = left.recommendation && left.recommendation[role] ? left.recommendation[role].score : 0;
          const rightScore = right.recommendation && right.recommendation[role] ? right.recommendation[role].score : 0;
          return rightScore - leftScore;
        });
      const best = candidates[0];
      if (best && best.recommendation && best.recommendation[role] && best.recommendation[role].score >= 40) {
        result[role] = { id: best.id, label: best.label || best.name };
      }
    }
    return result;
  }

  findSelected(role) {
    const target = this.selected[role];
    if (!target) {
      return null;
    }
    return this.scan.models.find((model) => model.id === target) || null;
  }

  async getServices() {
    const now = Date.now();
    if (this.services && now - this.servicesAt < 1500) {
      return this.services;
    }
    if (this.servicesPromise) {
      return this.servicesPromise;
    }
    this.servicesPromise = (async () => {
      try {
        const result = await this.manager.statusAll();
        this.services = result;
        this.servicesAt = Date.now();
        return result;
      } finally {
        this.servicesPromise = null;
      }
    })();
    return this.servicesPromise;
  }

  rememberState(state) {
    this.lastState = state;
  }

  onMemorySample(sample) {
    this.pushState({ memoryOverride: sample, skipStatus: true });
  }

  async buildState(options = {}) {
    const config = this.getConfig();
    const services = options.skipStatus && this.services
      ? this.services
      : await this.getServices();
    let sample = options.memoryOverride || this.memoryOverride || null;
    if (!sample && this.sampler) {
      sample = this.sampler.lastSample || (await this.sampler.sample().catch(() => null));
    }
    const recommendation = {};
    for (const role of ['autocomplete', 'chat']) {
      const chosen = this.scan.recommended[role];
      recommendation[role] = chosen ? { id: chosen.id, label: chosen.label } : null;
    }
    return {
      mode: this.mode,
      busy: Boolean(this.busy),
      busyText: this.busyText,
      message: this.message,
      version: (this.context.extension && this.context.extension.packageJSON && this.context.extension.packageJSON.version) || '0.0.0',
      config: {
        serviceMode: config.serviceMode,
        python: {
          path: config.python.path || null,
          importable: Boolean(config.python.importable),
        },
        context: config.context,
        ports: config.ports,
        chatEnabled: config.chatEnabled,
        continuePath: config.continuePath,
        continueSync: config.continueSync,
        legacyEndpoint: config.legacyEndpoint,
        modelRoots: config.modelRoots,
      },
      models: this.scan.models,
      scan: {
        scannedAt: this.scan.scannedAt,
        roots: this.scan.roots,
        errors: this.scan.errors,
      },
      recommended: recommendation,
      selected: { autocomplete: this.selected.autocomplete, chat: this.selected.chat },
      services,
      memory: sample,
      memoryHistory: this.sampler
        ? this.sampler.history.map((entry) => ({
            timestamp: entry.timestamp,
            totalFootprintBytes: entry.totalFootprintBytes,
          }))
        : [],
    };
  }

  emptyState() {
    return this.lastState || {
      mode: this.mode,
      busy: false,
      busyText: '',
      message: null,
      config: { context: { autocomplete: 8192, chat: 8192 }, python: {}, ports: {} },
      models: [],
      scan: { scannedAt: 0, roots: [], errors: [] },
      recommended: { autocomplete: null, chat: null },
      selected: { autocomplete: null, chat: null },
      services: {},
      memory: null,
      memoryHistory: [],
    };
  }

  async pushState(options = {}) {
    if (this.pushing) {
      this.pushQueued = options;
      return;
    }
    this.pushing = true;
    try {
      let state;
      try {
        state = await this.buildState(options);
      } catch (error) {
        this.log(`buildState failed: ${error.stack || error.message}`);
        state = this.emptyState();
      }
      this.lastState = state;
      this.updateStatusBar();
      if (this.sidebar) {
        this.sidebar.postState(state);
      }
      if (this.monitor) {
        const posted = this.monitor.webview.postMessage({ type: 'state', state });
        if (posted && posted.then) {
          posted.then(undefined, () => {});
        }
      }
    } finally {
      this.pushing = false;
      if (this.pushQueued) {
        const queued = this.pushQueued;
        this.pushQueued = null;
        this.pushState(queued);
      }
    }
  }

  setMessage(text, level) {
    this.messageSeq += 1;
    this.message = { id: this.messageSeq, text, level: level || 'info', at: Date.now() };
    this.log(`[${level || 'info'}] ${text}`);
    this.pushState({ skipStatus: true });
  }

  log(line) {
    if (this.output) {
      this.output.appendLine(`[${new Date().toISOString()}] ${line}`);
    }
  }

  updateStatusBar() {
    if (!this.statusItem) {
      return;
    }
    const label =
      this.mode === 'local' ? t('mode.local') : this.mode === 'off' ? t('mode.off') : t('mode.copilot');
    const icon = this.mode === 'local' ? '$(chip)' : this.mode === 'off' ? '$(circle-slash)' : '$(cloud)';
    this.statusItem.text = `${icon} ${t('statusBar.prefix')}: ${label}`;
    const config = this.getConfig();
    const detail =
      this.mode === 'local'
        ? `${t('svc.autocomplete')} :${config.ports.autocomplete} · ${t('svc.chat')} :${config.ports.chat}`
        : this.mode === 'copilot'
          ? (this.copilotDetected ? 'GitHub Copilot' : t('msg.copilotMissing'))
          : '';
    this.statusItem.tooltip = `${t('msg.pickMode')}\n${detail}`.trim();
    this.statusItem.show();
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------

  registerCommands() {
    const wrap = (handler) => async () => {
      try {
        await handler();
      } catch (error) {
        this.setMessage(error.message || String(error), 'error');
      }
    };
    const commands = {
      openPanel: () => this.openSidebar(),
      quickPick: () => this.quickPick(),
      useCopilot: () => this.runBusy(t('msg.applying'), () => this.applyMode('copilot')),
      useLocal: () => this.useLocal(),
      turnOff: () => this.runBusy(t('msg.applying'), () => this.applyMode('off')),
      refresh: () => this.refresh(),
      selectAutocompleteModel: () => this.pickModelInteractive('autocomplete'),
      selectChatModel: () => this.pickModelInteractive('chat'),
      rescanModels: () => this.rescanInteractive(),
      startServices: () => this.startInteractive(),
      stopServices: () => this.stopInteractive(),
      restartAutocomplete: () => this.restartInteractive('autocomplete'),
      openMemoryPanel: () => this.openMonitorPanel(),
      openLogs: () => this.showLogs(),
      openContinueConfig: () => this.openContinueFile(),
      openSettings: () => vscode.commands.executeCommand('workbench.action.openSettings', 'completionSwitcher'),
      takeoverServices: () => this.takeoverInteractive(),
    };
    for (const [name, handler] of Object.entries(commands)) {
      this.disposables.push(
        vscode.commands.registerCommand(`completionSwitcher.${name}`, wrap(handler)),
      );
    }
  }

  async openSidebar() {
    try {
      await vscode.commands.executeCommand('workbench.view.extension.completionSwitcher');
    } catch {
      // ignore; the view is already focusable from the activity bar
    }
    await this.pushState();
  }

  async refresh() {
    this.servicesAt = 0;
    await this.pushState();
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  async runBusy(text, task) {
    if (this.busy) {
      return undefined;
    }
    this.busy = true;
    this.busyText = text || t('msg.applying');
    this.pushState({ skipStatus: true });
    try {
      return await task();
    } catch (error) {
      this.log(`action failed: ${error.stack || error.message}`);
      this.setMessage(error.message || String(error), 'error');
      return undefined;
    } finally {
      this.busy = false;
      this.busyText = '';
      this.pushState();
    }
  }

  async handleMessage(message, source) {
    const data = message || {};
    try {
      if (data.type === 'ready' || data.type === 'refresh') {
        await this.pushState();
        return;
      }
      if (data.type !== 'action') {
        return;
      }
      await this.handleAction(data.action, data.payload || {}, source);
    } catch (error) {
      this.setMessage(error.message || String(error), 'error');
    }
  }

  async handleAction(action, payload) {
    switch (action) {
      case 'setMode':
        await this.runBusy(t('msg.applying'), () => this.applyMode(payload.mode));
        break;
      case 'selectModel':
        await this.runBusy(t('msg.restartBusy'), () => this.setSelectedModel(payload.role, payload.id));
        break;
      case 'setContext':
        await this.applyContext(payload.role, Number(payload.tokens));
        break;
      case 'rescanModels':
        await this.rescanInteractive();
        break;
      case 'startServices':
        await this.startInteractive();
        break;
      case 'startService':
        await this.runBusy(t('msg.serviceStart'), () => this.startRoleInteractive(payload.role));
        break;
      case 'stopService':
        await this.runBusy(t('msg.serviceStop'), () => this.stopRoleInteractive(payload.role));
        break;
      case 'stopServices':
        await this.stopInteractive();
        break;
      case 'restart':
        await this.restartInteractive(payload.role || 'autocomplete');
        break;
      case 'openMemoryPanel':
        await this.openMonitorPanel();
        break;
      case 'openLogs':
        await this.showLogs();
        break;
      case 'openContinueConfig':
        await this.openContinueFile();
        break;
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'completionSwitcher');
        break;
      case 'refresh':
        await this.refresh();
        break;
      case 'takeover':
        await this.takeoverInteractive();
        break;
      default:
        this.log(`unknown action: ${action}`);
        break;
    }
  }

  async applyMode(mode, options = {}) {
    if (!MODES.includes(mode)) {
      throw new Error(`unknown mode: ${mode}`);
    }
    const config = this.getConfig();
    const previous = this.mode;
    this.mode = mode;
    await this.context.globalState.update(MODE_KEY, mode);
    await this.updateSetting('editor', 'inlineSuggest.enabled', mode !== 'off');

    if (mode === 'copilot') {
      const installed = await this.setCopilotEnabled(true);
      this.copilotDetected = installed;
      await this.setContinueAutocomplete(false);
      if (!installed) {
        this.setMessage(t('msg.copilotMissing'), 'warn');
      }
    } else if (mode === 'local') {
      await this.setCopilotEnabled(false);
      await this.ensureModelSelection(config);
      this.startSampler();
      await this.ensureLocalServices(config);
      await this.setContinueAutocomplete(true);
      await this.syncContinue(config);
    } else {
      await this.setCopilotEnabled(false);
      await this.setContinueAutocomplete(false);
    }

    if (mode !== 'local') {
      // Cloud/off means the local stack is not needed any more: free the RAM
      // instead of leaving model servers alive in the background.
      this.stopSampler();
      if (config.stopServicesOnLeave !== false) {
        try {
          await this.manager.stopAll();
        } catch (error) {
          this.log(`停止本地服务失败：${error.message}`);
        }
        this.services = null;
        this.servicesPromise = null;
        // One fresh sample after stopping so the panel shows the real (≈0)
        // footprint instead of the last local value.
        this.memoryOverride = await this.sampler.sample().catch(() => null);
      }
    } else if (previous !== 'local') {
      this.memoryOverride = null;
    }

    this.updateStatusBar();
    if (!options.quiet) {
      this.setMessage(t('msg.modeSwitched', t(`mode.${mode}`)), 'ok');
    }
    await this.pushState();
  }

  async useLocal() {
    if (this.scan.models.length === 0) {
      await this.runBusy(t('msg.rescanning'), async () => {
        await this.scanModels();
      });
    }
    if (this.scan.models.length === 0) {
      this.setMessage(t('msg.noModels'), 'error');
      return;
    }
    if (!this.findSelected('autocomplete')) {
      const picked = await this.pickModelInteractive('autocomplete', { silent: true });
      if (!picked) {
        return;
      }
    }
    await this.runBusy(t('msg.applying'), () => this.applyMode('local'));
  }

  async quickPick() {
    const items = MODES.map((mode) => ({
      label:
        (mode === 'copilot' ? '$(cloud) ' : mode === 'local' ? '$(chip) ' : '$(circle-slash) ') +
        t(`mode.${mode}`),
      description: t(`mode.${mode}Desc`),
      mode,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      title: t('msg.pickMode'),
      placeHolder: t('msg.currentMode', t(`mode.${this.mode}`)),
    });
    if (!picked) {
      return;
    }
    if (picked.mode === 'local') {
      await this.useLocal();
      return;
    }
    await this.runBusy(t('msg.applying'), () => this.applyMode(picked.mode));
  }

  async setCopilotEnabled(enabled) {
    const command = enabled
      ? 'github.copilot.chat.completions.enable'
      : 'github.copilot.chat.completions.disable';
    let viaCommand = false;
    try {
      const commands = await vscode.commands.getCommands(true);
      if (commands.includes(command)) {
        await vscode.commands.executeCommand(command);
        viaCommand = true;
      }
    } catch {
      viaCommand = false;
    }
    if (!viaCommand) {
      try {
        const config = vscode.workspace.getConfiguration('github.copilot');
        const current = config.get('enable');
        const next = current && typeof current === 'object' ? { ...current, '*': enabled } : { '*': enabled };
        await config.update('enable', next, vscode.ConfigurationTarget.Global);
      } catch (error) {
        this.log(`cannot toggle copilot: ${error.message}`);
      }
    }
    return this.detectCopilot();
  }

  async setContinueAutocomplete(enabled) {
    await this.updateSetting('continue', 'enableTabAutocomplete', enabled);
    await this.updateSetting('continue', 'enableNextEdit', false);
  }

  async ensureModelSelection(config) {
    if (this.scan.models.length === 0) {
      await this.scanModels();
    }
    let changed = false;
    const recommended = this.scan.recommended;
    if (!this.findSelected('autocomplete')) {
      const fallback = recommended.autocomplete ? recommended.autocomplete.id : null;
      const firstStartable = (this.scan.models.find((model) => model.startable) || {}).id;
      this.selected.autocomplete = fallback || firstStartable || null;
      changed = changed || Boolean(this.selected.autocomplete);
    }
    if (config.chatEnabled && !this.findSelected('chat')) {
      const fallback = recommended.chat ? recommended.chat.id : null;
      const firstStartable = (this.scan.models.find((model) => model.startable && model.id !== this.selected.autocomplete) || {}).id;
      this.selected.chat = fallback || firstStartable || null;
      changed = changed || Boolean(this.selected.chat);
    }
    if (changed) {
      await this.persistSelection();
    }
  }

  async ensureLocalServices(config) {
    const errors = [];
    const autocomplete = this.findSelected('autocomplete');
    if (!autocomplete) {
      throw new Error(t('msg.noModelsForRole', t('model.autocomplete')));
    }
    if (!autocomplete.startable) {
      throw new Error(t('msg.noStartable'));
    }
    try {
      const result = await this.manager.startRole('autocomplete', autocomplete.path);
      this.log(`autocomplete service: ${JSON.stringify(result)}`);
    } catch (error) {
      errors.push(`${t('svc.autocomplete')}: ${error.message}`);
    }
    if (config.chatEnabled) {
      const chat = this.findSelected('chat');
      if (chat && chat.startable) {
        try {
          const result = await this.manager.startRole('chat', chat.path);
          this.log(`chat service: ${JSON.stringify(result)}`);
        } catch (error) {
          errors.push(`${t('svc.chat')}: ${error.message}`);
        }
      }
    }
    this.servicesAt = 0;
    if (errors.length > 0) {
      throw new Error(t('msg.healthFailed', errors.join('；')));
    }
    return true;
  }

  async setSelectedModel(role, id) {
    if (!role || !id) {
      return id;
    }
    if (this.selected[role] === id) {
      await this.pushState();
      return id;
    }
    this.selected[role] = id;
    await this.persistSelection();
    const config = this.getConfig();
    const model = this.findSelected(role);
    if (this.mode === 'local' && model && model.startable) {
      const statuses = await this.getServices();
      const status = statuses[role];
      if (status && status.healthy && status.modelPath && status.modelPath !== model.path) {
        this.log(`restarting ${role} with ${model.path}`);
        await this.manager.restartRole(role, model.path);
        this.servicesAt = 0;
      }
    }
    await this.syncContinue(config);
    this.setMessage(t('msg.modelSelected', ROLE_LABEL[role] ? ROLE_LABEL[role]() : role, model ? model.name : id), 'ok');
    await this.pushState();
    return id;
  }

  async persistSelection() {
    await this.context.globalState.update(SELECTED_KEY, {
      autocomplete: this.selected.autocomplete,
      chat: this.selected.chat,
    });
  }

  async pickModelInteractive(role, options = {}) {
    if (role !== 'autocomplete' && role !== 'chat') {
      return null;
    }
    if (this.scan.models.length === 0) {
      await this.scanModels();
    }
    const candidates = this.scan.models.filter((model) => model.format === 'mlx');
    if (candidates.length === 0) {
      this.setMessage(t('msg.noModels'), 'error');
      return null;
    }
    const recommended = this.scan.recommended[role];
    const recommendedId = recommended ? recommended.id : null;
    const sorted = candidates.slice().sort((left, right) => {
      const leftRank = left.id === recommendedId ? 1 : 0;
      const rightRank = right.id === recommendedId ? 1 : 0;
      if (leftRank !== rightRank) {
        return rightRank - leftRank;
      }
      return (right.sizeBytes || 0) - (left.sizeBytes || 0);
    });
    const currentLabel = this.selected[role]
      ? this.selected[role]
      : t('model.none');
    const items = sorted.map((model) => {
      const meta = [];
      if (model.paramsLabel) {
        meta.push(model.paramsLabel);
      }
      if (model.quant && model.quant !== 'unknown') {
        meta.push(model.quant);
      }
      if (model.contextLength) {
        meta.push(`${Math.round(model.contextLength / 1024)}K ctx`);
      }
      if (model.sizeBytes) {
        meta.push(util.formatBytes(model.sizeBytes));
      }
      return {
        label: (model.id === recommendedId ? '$(star) ' : '') + model.name,
        description: meta.join(' · '),
        detail: model.path,
        model,
      };
    });
    const picked = await vscode.window.showQuickPick(items, {
      title: t('msg.selectModel', ROLE_LABEL[role]()),
      placeHolder: t('msg.currentMode', currentLabel),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) {
      return null;
    }
    return this.setSelectedModel(role, picked.model.id);
  }

  async applyContext(role, tokens) {
    if (role !== 'autocomplete' && role !== 'chat') {
      return;
    }
    if (!Number.isFinite(tokens)) {
      this.setMessage(t('config.invalidCtx', continueConfig.CONTEXT_MIN, continueConfig.CONTEXT_MAX), 'error');
      return;
    }
    const value = continueConfig.normalizeContext(tokens, 8192);
    if (value < continueConfig.CONTEXT_MIN || value > continueConfig.CONTEXT_MAX) {
      this.setMessage(t('config.invalidCtx', continueConfig.CONTEXT_MIN, continueConfig.CONTEXT_MAX), 'error');
      return;
    }
    this.doingConfigChange = true;
    try {
      await this.updateSetting('completionSwitcher', `${role}.contextLength`, value);
    } finally {
      this.doingConfigChange = false;
    }
    await this.syncContinue(this.getConfig());
    this.setMessage(t('ctx.applied'), 'ok');
    await this.pushState();
  }

  async syncContinue(config) {
    if (!config.continueSync) {
      return null;
    }
    const spec = {};
    const autocomplete = this.findSelected('autocomplete');
    if (autocomplete) {
      spec.autocomplete = {
        model: 'default_model',
        provider: 'lmstudio',
        apiBase: config.apiBases.autocomplete,
        contextTokens: config.context.autocomplete,
        fimTemplate: continueConfig.fimTemplateFor(autocomplete.hasFim),
        legacyEndpoint: config.legacyEndpoint,
      };
    }
    const chat = this.findSelected('chat');
    if (chat && config.chatEnabled) {
      spec.chat = {
        model: 'default_model',
        provider: 'lmstudio',
        apiBase: config.apiBases.chat,
        contextTokens: config.context.chat,
      };
    }
    if (!spec.autocomplete && !spec.chat) {
      return null;
    }
    try {
      const result = continueConfig.patchContinueConfigFile(config.continuePath, spec);
      this.log(`continue config ${result.filePath}: ${result.changes.map((entry) => `${entry.entry}.${entry.key}=${entry.action}`).join(', ')}`);
      return result;
    } catch (error) {
      this.log(`continue config sync failed: ${error.stack || error.message}`);
      this.setMessage(t('msg.continueFailed', error.message), 'error');
      return null;
    }
  }

  async scanModels() {
    let result;
    try {
      result = models.scanModels({ roots: this.getConfig().modelRoots });
    } catch (error) {
      throw new Error(t('msg.scanFailed', error.message));
    }
    this.scan = {
      scannedAt: result.scannedAt || Date.now(),
      roots: result.roots || [],
      models: result.models || [],
      errors: result.errors || [],
      recommended: this.recomputeRecommendation(result.models || []),
    };
    // Drop selections that no longer exist.
    for (const role of ['autocomplete', 'chat']) {
      if (this.selected[role] && !this.findSelected(role)) {
        this.selected[role] = null;
      }
    }
    await this.persistSelection();
    await this.context.globalState.update(MODELS_CACHE_KEY, {
      scannedAt: this.scan.scannedAt,
      models: this.scan.models,
    });
    this.log(
      `scanned models: ${this.scan.models.length} (roots: ${this.scan.roots
        .map((root) => `${root.root}${root.exists ? '' : ' [missing]'}`)
        .join(', ')})`,
    );
    return this.scan;
  }

  async rescanInteractive() {
    await this.runBusy(t('msg.rescanning'), async () => {
      await this.scanModels();
      await this.ensureModelSelection(this.getConfig());
      this.setMessage(t('msg.modelsFound', this.scan.models.length), 'ok');
    });
  }

  async startInteractive() {
    await this.runBusy(t('msg.serviceStart'), async () => {
      const config = this.getConfig();
      await this.ensureModelSelection(config);
      await this.ensureLocalServices(config);
      await this.syncContinue(config);
      this.setMessage(t('msg.serviceReady'), 'ok');
    });
  }

  /** Start one role on its own (sidebar per-service switch). */
  async startRoleInteractive(role) {
    if (role !== 'autocomplete' && role !== 'chat') {
      throw new Error(`unknown role: ${role}`);
    }
    const config = this.getConfig();
    if (this.mode !== 'local') {
      // Local services only make sense in local mode; switch first so the
      // Continue/Copilot side and the status bar stay consistent.
      await this.applyMode('local', { quiet: true });
    }
    await this.ensureModelSelection(config);
    let model = this.findSelected(role);
    if (!model) {
      // Explicit per-service start: pick something sensible instead of failing
      // when the chat service was never enabled/selected before.
      const recommended = this.scan && this.scan.recommended && this.scan.recommended[role];
      const otherRole = role === 'autocomplete' ? 'chat' : 'autocomplete';
      const taken = this.findSelected(otherRole);
      const fallback = this.scan && (
        (recommended && this.scan.models.find((item) => item.id === recommended.id && item.startable))
        || this.scan.models.find((item) => item.startable && (!taken || item.id !== taken.id))
      );
      if (fallback) {
        this.selected[role] = fallback.id;
        await this.persistSelection();
        model = this.findSelected(role);
      }
    }
    if (!model) {
      throw new Error(t('msg.noModelsForRole', ROLE_LABEL[role]()));
    }
    if (!model.startable) {
      throw new Error(t('msg.noStartable'));
    }
    await this.manager.startRole(role, model.path);
    this.servicesAt = 0;
    this.startSampler();
    await this.syncContinue(config);
    this.setMessage(t('msg.serviceReady'), 'ok');
  }

  /** Stop one role on its own (sidebar per-service switch). */
  async stopRoleInteractive(role) {
    if (role !== 'autocomplete' && role !== 'chat') {
      throw new Error(`unknown role: ${role}`);
    }
    await this.manager.stopRole(role);
    this.servicesAt = 0;
    this.services = null;
    this.servicesPromise = null;
    // One fresh sample right away so the memory chart drops to the real value.
    this.memoryOverride = await this.sampler.sample().catch(() => null);
    if (this.mode === 'local') {
      this.startSampler();
    }
    this.setMessage(t('msg.stopped'), 'ok');
  }

  async stopInteractive() {
    await this.runBusy(t('msg.serviceStop'), async () => {
      await this.manager.stopAll();
      this.servicesAt = 0;
      this.stopSampler();
      this.setMessage(t('msg.stopped'), 'ok');
    });
  }

  async restartInteractive(role) {
    await this.runBusy(t('msg.restartBusy'), async () => {
      const model = this.findSelected(role);
      if (!model) {
        throw new Error(t('msg.noModelsForRole', ROLE_LABEL[role] ? ROLE_LABEL[role]() : role));
      }
      if (!model.startable) {
        throw new Error(t('msg.noStartable'));
      }
      await this.manager.restartRole(role, model.path);
      this.servicesAt = 0;
      this.startSampler();
      this.setMessage(t('msg.serviceReady'), 'ok');
    });
  }

  async takeoverInteractive() {
    const adoptable = await this.manager.detectAdoptable();
    const labels = Array.from(
      new Set(adoptable.flatMap((entry) => entry.agentLabels || [])),
    );
    if (adoptable.length === 0) {
      this.setMessage(t('msg.takeoverNothing'), 'info');
      return;
    }
    const detail = labels.length > 0
      ? labels.join(', ')
      : adoptable.map((entry) => `${entry.role}:${entry.port}`).join(', ');
    const choice = await vscode.window.showWarningMessage(
      t('msg.takeoverConfirm', detail),
      { modal: true },
      t('msg.takeoverYes'),
      t('msg.cancel'),
    );
    if (choice !== t('msg.takeoverYes')) {
      return;
    }
    await this.runBusy(t('msg.takeoverBusy'), async () => {
      for (const role of ['autocomplete', 'chat']) {
        await this.manager.stopRole(role);
      }
      this.servicesAt = 0;
      await this.applyMode('local', { quiet: true });
      this.setMessage(t('msg.takeover'), 'ok');
    });
  }

  // -------------------------------------------------------------------------
  // Memory sampling
  // -------------------------------------------------------------------------

  startSampler() {
    if (!this.sampler) {
      return;
    }
    this.sampler.setInterval(this.getConfig().memoryIntervalMs);
    this.sampler.start();
  }

  stopSampler() {
    if (this.sampler) {
      this.sampler.stop();
    }
  }

  // -------------------------------------------------------------------------
  // Logs / files
  // -------------------------------------------------------------------------

  async showLogs() {
    const parts = [`log directory: ${this.logDir}`];
    for (const role of ['autocomplete', 'chat']) {
      const file = path.join(this.logDir, `${role}.log`);
      const tail = this.manager.readLogTail(role, 120);
      parts.push(`\n===== ${role} (${file}) =====\n${tail || '(empty)'}`);
    }
    this.output.clear();
    this.output.append(parts.join('\n'));
    this.output.show(true);
  }

  async openContinueFile() {
    const file = this.getConfig().continuePath;
    if (!fs.existsSync(file)) {
      this.setMessage(t('msg.continueMissing'), 'warn');
      return;
    }
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      await vscode.window.showTextDocument(document, { preview: true });
    } catch (error) {
      this.setMessage(t('config.openFailed', error.message), 'error');
    }
  }

  async openMonitorPanel() {
    if (this.monitor) {
      this.monitor.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'completionSwitcher.memory',
      t('panel.title'),
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.monitor = panel;
    const state = this.lastState || (await this.buildState());
    panel.webview.html = webview.buildHtml({
      kind: 'monitor',
      nonce: randomNonce(),
      cspSource: panel.webview.cspSource,
      state,
      i18n: strings.allStrings(),
    });
    panel.webview.onDidReceiveMessage((message) => this.handleMessage(message, 'monitor'));
    panel.onDidDispose(() => {
      this.monitor = null;
    });
    this.startSampler();
  }

  // -------------------------------------------------------------------------
  // Configuration changes
  // -------------------------------------------------------------------------

  onConfigChange(event) {
    if (!event.affectsConfiguration('completionSwitcher')) {
      return;
    }
    if (event.affectsConfiguration('completionSwitcher.pythonPath')) {
      this.invalidatePythonCache();
    }
    if (this.sampler && event.affectsConfiguration('completionSwitcher.memory.sampleIntervalMs')) {
      this.sampler.setInterval(this.getConfig().memoryIntervalMs);
    }
    this.updateStatusBar();
    this.pushState();
  }
}

let controller = null;

function activate(context) {
  controller = new Controller(context);
  return controller.activate();
}

function deactivate() {
  if (controller) {
    controller.deactivate();
    controller = null;
  }
}

module.exports = { activate, deactivate };
