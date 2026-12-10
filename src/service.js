'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('./util');

const MLX_MODULE = 'mlx_lm';
const HEALTH_TIMEOUT_MS = 240000;

function uid() {
  return typeof process.getuid === 'function' ? process.getuid() : 0;
}

/**
 * Owns the lifecycle of the local OpenAI-compatible model services.
 *
 * Roles: `autocomplete` (FIM / tab completion) and `chat`.
 * The first time a healthy service is found that the extension did not start,
 * it is adopted in read-only mode: it is reused, and only stopped when the
 * user explicitly asks (switching models / stop button), after which the
 * legacy launchd agent (if any) is unloaded so it cannot respawn the old model.
 */
class ServiceManager {
  constructor(options) {
    this.stateFile = options.stateFile;
    this.logDir = options.logDir;
    this.getConfig = options.getConfig;
    this.log = options.log || (() => {});
    this.queue = new Map();
  }

  // -- state ---------------------------------------------------------------

  readState() {
    const state = util.readJsonFile(this.stateFile, null);
    return state && typeof state === 'object' ? state : { roles: {} };
  }

  writeState(state) {
    util.mkdirp(path.dirname(this.stateFile));
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2), 'utf8');
    } catch (error) {
      this.log(`写入服务状态失败: ${error.message}`);
    }
  }

  logFileFor(role) {
    return path.join(this.logDir, `${role}.log`);
  }

  baseUrlFor(role) {
    const config = this.getConfig();
    return config.apiBases[role] || `http://127.0.0.1:${config.ports[role]}/v1`;
  }

  async serialize(role, task) {
    const previous = this.queue.get(role) || Promise.resolve();
    const next = previous.then(task, task);
    this.queue.set(
      role,
      next.catch(() => {}),
    );
    return next;
  }

  // -- probing -------------------------------------------------------------

  async health(role) {
    return util.probeHealth(this.baseUrlFor(role), 1500);
  }

  async probeModel(role) {
    try {
      const response = await util.getJson(`${this.baseUrlFor(role)}/models`, 2000);
      const first = Array.isArray(response.json?.data) ? response.json.data[0] : null;
      if (first) {
        return {
          id: first.id || null,
          path: first.id && path.isAbsolute(first.id) ? first.id : null,
        };
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  async findListeningPid(port) {
    if (!port) {
      return null;
    }
    if (process.platform === 'win32') {
      const result = util.runCommand('netstat', ['-ano', '-p', 'TCP'], { timeout: 5000 });
      const line = result.stdout
        .split(/\r?\n/)
        .find((row) => new RegExp(`[:.]${port}\\s`).test(row) && /LISTENING/i.test(row));
      if (line) {
        const match = /\s(\d+)\s*$/.exec(line.trim());
        return match ? Number(match[1]) : null;
      }
      return null;
    }
    const result = util.runCommand('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { timeout: 5000 });
    if (result.ok && result.stdout.trim()) {
      return Number(result.stdout.trim().split(/\s+/)[0]) || null;
    }
    return null;
  }

  /** Candidate legacy launchd agents that reference this port (macOS only). */
  legacyAgentsForPort(port) {
    if (process.platform !== 'darwin') {
      return [];
    }
    const dirs = [path.join(os.homedir(), 'Library', 'LaunchAgents'), '/Library/LaunchAgents'];
    const agents = [];
    // Plists are XML: "<string>1235</string>" — accept `>`, `<` and quotes as
    // boundaries so both shell snippets and plist values match.
    const portPattern = new RegExp(`(?:^|[\\s=:>"'])${port}(?:$|[\\s;<"'])`);
    for (const dir of dirs) {
      if (!util.isDir(dir)) {
        continue;
      }
      let files = [];
      try {
        files = fs.readdirSync(dir).filter((name) => name.endsWith('.plist'));
      } catch {
        continue;
      }
      for (const name of files) {
        const file = path.join(dir, name);
        let content = '';
        try {
          content = fs.readFileSync(file, 'utf8');
        } catch {
          continue;
        }
        if (!/mlx|mlx_lm/i.test(content) && !portPattern.test(content)) {
          continue;
        }
        if (!portPattern.test(content)) {
          continue;
        }
        const labelMatch = /<key>Label<\/key>\s*<string>([^<]+)<\/string>/.exec(content);
        agents.push({
          label: labelMatch ? labelMatch[1] : name.replace(/\.plist$/, ''),
          file,
        });
      }
    }
    return agents;
  }

  async unloadLegacy(role) {
    const config = this.getConfig();
    const port = config.ports[role];
    const agents = this.legacyAgentsForPort(port);
    if (agents.length === 0) {
      return { unloaded: [], killed: false };
    }
    const unloaded = [];
    for (const agent of agents) {
      const bootout = util.runCommand('launchctl', ['bootout', `gui/${uid()}/${agent.label}`], { timeout: 15000 });
      let ok = bootout.ok;
      if (!ok) {
        const unload = util.runCommand('launchctl', ['unload', agent.file], { timeout: 15000 });
        ok = unload.ok;
      }
      if (ok) {
        unloaded.push(agent.label);
        this.log(`已卸载 launchd 服务 ${agent.label}`);
      } else {
        this.log(`卸载 launchd 服务失败 ${agent.label}: ${bootout.stderr || bootout.stdout}`);
      }
    }
    // Make sure the old process is really gone.
    const pid = await this.findListeningPid(port);
    let killed = false;
    if (pid) {
      killed = await util.killProcess(pid, 5000);
    }
    return { unloaded, killed, stillListening: await this.health(role) };
  }

  /** Wait until nothing listens on `port` (a stopped server may take a moment). */
  async waitPortFree(port, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const pid = await this.findListeningPid(port);
      if (!pid) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }

  /**
   * Kill every `mlx_lm server` process whose `--port` is one of ours, including
   * ones that no longer listen (crash loops, orphans from earlier sessions).
   * Skipped in external mode, where the user owns the servers.
   */
  async killStrayServers() {
    const config = this.getConfig();
    if (config.serviceMode === 'external') {
      return [];
    }
    const result = util.runCommand('ps', ['-Ao', 'pid=,command='], { timeout: 8000 });
    if (!result.ok) {
      return [];
    }
    const ports = new Set([String(config.ports.autocomplete), String(config.ports.chat)]);
    const killed = [];
    for (const line of String(result.stdout || '').split('\n')) {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (!match) {
        continue;
      }
      const pid = Number(match[1]);
      const command = match[2];
      if (pid === process.pid || pid <= 1) {
        continue;
      }
      if (!/mlx_lm\s+server/.test(command)) {
        continue;
      }
      const portMatch = /--port[\s=]+(\d+)/.exec(command);
      if (!portMatch || !ports.has(portMatch[1])) {
        continue;
      }
      if (!util.isProcessAlive(pid)) {
        continue;
      }
      const ok = await util.killProcess(pid, 4000);
      this.log(`清理残留 mlx 服务 pid ${pid}（端口 ${portMatch[1]}）→ ${ok ? '成功' : '失败'}`);
      killed.push({ pid, port: Number(portMatch[1]), ok });
    }
    return killed;
  }

  // -- lifecycle -----------------------------------------------------------

  async status(role) {
    const config = this.getConfig();
    const state = this.readState();
    const recorded = state.roles[role] || null;
    const healthy = await this.health(role);
    let pid = recorded && util.isProcessAlive(recorded.pid) ? recorded.pid : null;
    if (!pid && healthy) {
      pid = await this.findListeningPid(config.ports[role]);
    }
    let model = recorded && recorded.model ? recorded.model : null;
    let modelPath = recorded && recorded.modelPath ? recorded.modelPath : null;
    if (healthy && !model) {
      const probe = await this.probeModel(role);
      model = probe ? probe.id : null;
      modelPath = probe ? probe.path : null;
    }
    return {
      role,
      port: config.ports[role],
      baseUrl: this.baseUrlFor(role),
      healthy,
      pid,
      model,
      modelPath,
      startedAt: recorded ? recorded.startedAt : null,
      adopted: Boolean(recorded ? recorded.adopted : healthy),
      managed: Boolean(recorded && !recorded.adopted),
      externalMode: config.serviceMode === 'external',
    };
  }

  async statusAll() {
    const statuses = {};
    for (const role of ['autocomplete', 'chat']) {
      statuses[role] = await this.status(role);
    }
    return statuses;
  }

  buildStartCommand(role, modelPath) {
    const config = this.getConfig();
    const port = config.ports[role];
    const apiBase = config.apiBases[role];
    const isLocalBase = !apiBase || /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(apiBase);
    if (!isLocalBase) {
      throw new Error(`external 模式且 apiBase 指向远程地址（${apiBase}），无需本地启动。请使用「启动服务」前清空 apiBase 或切换到 managed 模式。`);
    }
    if (config.serviceMode === 'external') {
      if (!config.startCommand) {
        throw new Error('external 模式下需要配置 completionSwitcher.service.startCommand。');
      }
      const rendered = util.fillTemplate(config.startCommand, {
        role,
        port,
        model: modelPath || '',
        python: config.python?.path || 'python3',
      });
      return { shell: true, command: rendered, args: [] };
    }
    const python = config.python;
    if (!python || !python.path) {
      throw new Error('未找到可用的 Python 解释器。请设置 completionSwitcher.pythonPath。');
    }
    if (!python.importable) {
      throw new Error(`Python 环境缺少 mlx-lm：${python.path}。请 pip install -U mlx-lm，或在设置中指定正确的解释器。`);
    }
    if (!modelPath) {
      throw new Error('请先选择要加载的本地模型。');
    }
    const args = [
      '-m',
      MLX_MODULE,
      'server',
      '--model',
      modelPath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      ...(Array.isArray(config.extraArgs) ? config.extraArgs.map(String) : []),
    ];
    return { shell: false, command: python.path, args };
  }

  async startRole(role, modelPath) {
    return this.serialize(role, async () => {
      const config = this.getConfig();
      let state = this.readState();
      const healthy = await this.health(role);

      if (healthy) {
        const probe = await this.probeModel(role);
        const current = probe && probe.path ? probe.path : null;
        const wanted = modelPath ? path.resolve(util.expandHome(modelPath)) : null;
        if (!modelPath || !current || !wanted || path.resolve(current) === path.resolve(wanted)) {
          this.log(`${role}: 服务已就绪，复用现有进程`);
          if (!state.roles[role]) {
            state.roles[role] = {
              pid: await this.findListeningPid(config.ports[role]),
              model: probe ? probe.id : null,
              modelPath: probe ? probe.path : null,
              port: config.ports[role],
              startedAt: Date.now(),
              adopted: true,
            };
            this.writeState(state);
          }
          return this.status(role);
        }
        // Different model is loaded: stop first (internal, no re-queue).
        await this._stopRole(role);
        state = this.readState();
      }

      // A leftover process may still hold the port (crash loop, orphan, or a
      // launchd agent whose unload failed). Free it before spawning.
      const occupied = await this.findListeningPid(config.ports[role]);
      if (occupied) {
        this.log(`${role}: 端口 ${config.ports[role]} 被 pid ${occupied} 占用，先停止`);
        await this.unloadLegacy(role);
        const again = await this.findListeningPid(config.ports[role]);
        if (again) {
          await util.killProcess(again, 5000);
        }
      }
      if (!(await this.waitPortFree(config.ports[role], 8000))) {
        await this.killStrayServers();
        if (!(await this.waitPortFree(config.ports[role], 3000))) {
          throw new Error(`${role} 端口 ${config.ports[role]} 仍被占用，请检查是否有其他服务。`);
        }
      }

      const command = this.buildStartCommand(role, modelPath);
      const logFile = this.logFileFor(role);
      this.log(
        `${role}: 启动 ${command.shell ? command.command : `${command.command} ${command.args.join(' ')}`}`,
      );
      const { pid } = util.spawnDetached(command.command, command.args, {
        logFile,
        cwd: os.homedir(),
        env: { PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
      });
      state.roles[role] = {
        pid: pid || null,
        port: config.ports[role],
        model: path.basename(modelPath || ''),
        modelPath,
        startedAt: Date.now(),
        adopted: false,
      };
      this.writeState(state);

      try {
        await util.waitForHealth(this.baseUrlFor(role), HEALTH_TIMEOUT_MS, 700);
      } catch (error) {
        this.log(`${role}: 启动失败 ${error.message}`);
        if (pid) {
          await util.killProcess(pid, 3000);
        }
        delete state.roles[role];
        this.writeState(state);
        throw new Error(`${role} 服务启动失败：${error.message}\n日志：${logFile}`);
      }
      this.log(`${role}: 就绪（pid ${pid}）`);
      return this.status(role);
    });
  }

  async stopRole(role) {
    return this.serialize(role, () => this._stopRole(role));
  }

  async _stopRole(role) {
    const config = this.getConfig();
    const state = this.readState();
    const recorded = state.roles[role] || null;
    let pid = recorded && recorded.pid ? recorded.pid : null;
    if (!pid) {
      pid = await this.findListeningPid(config.ports[role]);
    }
    if (pid && util.isProcessAlive(pid)) {
      const ok = await util.killProcess(pid, 6000);
      this.log(`${role}: 停止 pid ${pid} → ${ok ? '成功' : '失败'}`);
    }
    // A launchd agent with KeepAlive may respawn immediately; unload it.
    const legacy = this.legacyAgentsForPort(config.ports[role]);
    if (legacy.length > 0) {
      await this.unloadLegacy(role);
    }
    delete state.roles[role];
    this.writeState(state);
    return this.status(role);
  }

  async stopAll() {
    const result = {};
    for (const role of ['autocomplete', 'chat']) {
      result[role] = await this.stopRole(role);
    }
    // Remove leftovers that are not tracked any more (failed spawns, orphans,
    // or processes whose launchd agent could not be unloaded).
    result.strays = await this.killStrayServers();
    return result;
  }

  async restartRole(role, modelPath) {
    await this.stopRole(role);
    return this.startRole(role, modelPath);
  }

  async readLogTail(role, lines = 200) {
    const file = this.logFileFor(role);
    try {
      const content = fs.readFileSync(file, 'utf8');
      return content.split(/\r?\n/).slice(-lines).join('\n');
    } catch {
      return '';
    }
  }

  /** Detect services the extension did not start (launchd, manual, other tools). */
  async detectAdoptable() {
    const config = this.getConfig();
    const found = [];
    for (const role of ['autocomplete', 'chat']) {
      const healthy = await this.health(role);
      if (!healthy) {
        continue;
      }
      const probe = await this.probeModel(role);
      const agents = this.legacyAgentsForPort(config.ports[role]);
      found.push({
        role,
        port: config.ports[role],
        agentLabels: agents.map((agent) => agent.label),
        model: probe ? probe.id : null,
      });
    }
    return found;
  }
}

module.exports = { ServiceManager, MLX_MODULE, HEALTH_TIMEOUT_MS };
