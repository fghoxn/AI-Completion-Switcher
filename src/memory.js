'use strict';

const fs = require('fs');
const os = require('os');
const util = require('./util');

const SYSTEM_CACHE_MS = 2000;
const VSCODE_CACHE_MS = 2000;

let systemCache = { at: 0, value: null };
let vscodeCache = { at: 0, value: null };

function parseSizeToBytes(text) {
  const match = /([\d.]+)\s*(B|KB|MB|GB|TB|K|M|G|T)/i.exec(String(text || ''));
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  const unit = match[2].toUpperCase().replace(/B$/, '');
  const factors = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
  return Math.round(value * (factors[unit] || 1));
}

function readDarwinMemory() {
  const total = Number(util.runCommand('sysctl', ['-n', 'hw.memsize'], { timeout: 3000 }).stdout.trim()) || 0;
  const vmStat = util.runCommand('vm_stat', [], { timeout: 3000 }).stdout;
  const pageMatch = /page size of (\d+) bytes/.exec(vmStat);
  const pageSize = pageMatch ? Number(pageMatch[1]) : 4096;
  const readPages = (label) => {
    const regex = new RegExp(`^${label}:\\s+(\\d+)\\.`, 'm');
    const match = regex.exec(vmStat);
    return match ? Number(match[1]) : 0;
  };
  const active = readPages('Pages active');
  const wired = readPages('Pages wired down');
  const compressed = readPages('Pages occupied by compressor');
  const used = (active + wired + compressed) * pageSize;
  const wiredBytes = wired * pageSize;
  const swap = util.runCommand('sysctl', ['-n', 'vm.swapusage'], { timeout: 3000 }).stdout;
  const swapTotal = parseSizeToBytes((/total\s*=\s*([\d.]+\s*[KMGT]?B?)/i.exec(swap) || [])[1]);
  const swapUsed = parseSizeToBytes((/used\s*=\s*([\d.]+\s*[KMGT]?B?)/i.exec(swap) || [])[1]);
  return {
    totalBytes: total,
    usedBytes: used,
    freeBytes: Math.max(0, total - used),
    wiredBytes,
    swapTotalBytes: swapTotal,
    swapUsedBytes: swapUsed,
  };
}

function readLinuxMemory() {
  let total = 0;
  let available = 0;
  try {
    const info = fs.readFileSync('/proc/meminfo', 'utf8');
    const totalMatch = /MemTotal:\s+(\d+) kB/.exec(info);
    const availMatch = /MemAvailable:\s+(\d+) kB/.exec(info);
    const swapTotalMatch = /SwapTotal:\s+(\d+) kB/.exec(info);
    const swapFreeMatch = /SwapFree:\s+(\d+) kB/.exec(info);
    total = totalMatch ? Number(totalMatch[1]) * 1024 : 0;
    available = availMatch ? Number(availMatch[1]) * 1024 : 0;
    const swapTotal = swapTotalMatch ? Number(swapTotalMatch[1]) * 1024 : null;
    const swapFree = swapFreeMatch ? Number(swapFreeMatch[1]) * 1024 : null;
    return {
      totalBytes: total,
      usedBytes: Math.max(0, total - available),
      freeBytes: available,
      swapTotalBytes: swapTotal,
      swapUsedBytes: swapTotal !== null && swapFree !== null ? swapTotal - swapFree : null,
    };
  } catch {
    return { totalBytes: os.totalmem(), usedBytes: os.totalmem() - os.freemem(), freeBytes: os.freemem() };
  }
}

function readWindowsMemory() {
  const script =
    'Get-CimInstance Win32_OperatingSystem | Select-Object TotalVisibleMemorySize,FreePhysicalMemory | ConvertTo-Json';
  const result = util.runCommand('powershell', ['-NoProfile', '-Command', script], { timeout: 8000 });
  try {
    const parsed = JSON.parse(result.stdout);
    const total = Number(parsed.TotalVisibleMemorySize) * 1024;
    const free = Number(parsed.FreePhysicalMemory) * 1024;
    return { totalBytes: total, usedBytes: total - free, freeBytes: free };
  } catch {
    return { totalBytes: os.totalmem(), usedBytes: os.totalmem() - os.freemem(), freeBytes: os.freemem() };
  }
}

/** Cached system memory + swap + CPU load information. */
function readSystemMemory(force = false) {
  const now = Date.now();
  if (!force && systemCache.value && now - systemCache.at < SYSTEM_CACHE_MS) {
    return systemCache.value;
  }
  let base;
  if (process.platform === 'darwin') {
    base = readDarwinMemory();
  } else if (process.platform === 'win32') {
    base = readWindowsMemory();
  } else {
    base = readLinuxMemory();
  }
  const cores = os.cpus()?.length || 1;
  const load = os.loadavg()[0] || 0;
  const value = {
    ...base,
    percent: base.totalBytes > 0 ? (base.usedBytes / base.totalBytes) * 100 : 0,
    swapPercent:
      base.swapTotalBytes && base.swapTotalBytes > 0 ? (base.swapUsedBytes / base.swapTotalBytes) * 100 : 0,
    cpuPercent: Math.min(100, Math.round((load / cores) * 100)),
    cores,
    load1: Math.round(load * 100) / 100,
  };
  systemCache = { at: now, value };
  return value;
}

/** Physical footprint (bytes) of one process. */
function readProcessFootprint(pid) {
  if (!pid || !util.isProcessAlive(pid)) {
    return null;
  }
  if (process.platform === 'darwin') {
    const result = util.runCommand('footprint', ['-p', String(pid)], { timeout: 6000 });
    if (result.ok) {
      // `footprint` prints "Footprint: 1996 MB" in the header; the detailed
      // dump also carries a "phys_footprint:" line on some macOS versions.
      const match =
        /phys_footprint:\s*([\d.]+\s*(?:KB|MB|GB|B))/i.exec(result.stdout) ||
        /\bFootprint:\s*([\d.]+\s*(?:KB|MB|GB|B))/i.exec(result.stdout);
      if (match) {
        return parseSizeToBytes(match[1]);
      }
    }
    const ps = util.runCommand('ps', ['-o', 'rss=', '-p', String(pid)], { timeout: 3000 });
    if (ps.ok) {
      const kb = Number(ps.stdout.trim());
      return Number.isFinite(kb) ? kb * 1024 : null;
    }
    return null;
  }
  if (process.platform === 'win32') {
    const script = `Get-Process -Id ${Number(pid)} | Select-Object WorkingSet64 | ConvertTo-Json`;
    const result = util.runCommand('powershell', ['-NoProfile', '-Command', script], { timeout: 8000 });
    try {
      const parsed = JSON.parse(result.stdout);
      return Number(parsed.WorkingSet64) || null;
    } catch {
      return null;
    }
  }
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /VmRSS:\s+(\d+) kB/.exec(status);
    return match ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

/**
 * Summed RSS of the VS Code application processes (main, renderer, GPU helpers
 * and extension hosts). Local model servers are children of the extension host
 * but are separate processes, so they are deliberately not included here: they
 * are measured with `readProcessFootprint` and account as their own slice.
 */
function readVSCodeRss(force = false) {
  const now = Date.now();
  if (!force && vscodeCache.value !== null && now - vscodeCache.at < VSCODE_CACHE_MS) {
    return vscodeCache.value;
  }
  let bytes = 0;
  let processes = 0;
  const consumePs = (filter) => {
    const result = util.runCommand('ps', ['-Ao', 'pid=,rss=,command='], { timeout: 4000 });
    if (!result.ok) {
      return;
    }
    for (const line of result.stdout.split('\n')) {
      const match = /^\s*\d+\s+(\d+)\s+(.+)$/.exec(line);
      if (!match || !filter(match[2])) {
        continue;
      }
      bytes += Number(match[1]) * 1024;
      processes += 1;
    }
  };
  try {
    if (process.platform === 'darwin') {
      consumePs((command) => /Visual Studio Code(?: - Insiders)?\.app\//.test(command));
    } else if (process.platform === 'linux') {
      consumePs((command) => /(\/usr\/share\/code|\/usr\/lib\/code|\/opt\/(?:.*\/)?code)\b|Code Helper/i.test(command));
    } else if (process.platform === 'win32') {
      const result = util.runCommand('tasklist', ['/FI', 'IMAGENAME eq Code.exe', '/FO', 'CSV', '/NH'], { timeout: 5000 });
      if (result.ok) {
        for (const line of result.stdout.split('\n')) {
          if (!/Code\.exe/i.test(line)) {
            continue;
          }
          const columns = line.split('","').map((part) => part.replace(/^"+|"+$/g, ''));
          const kb = Number(String(columns[4] || '').replace(/[^\d]/g, ''));
          if (Number.isFinite(kb) && kb > 0) {
            bytes += kb * 1024;
            processes += 1;
          }
        }
      }
    }
  } catch {
    // best effort: a memory chart must never break the sidebar
  }
  const value = { bytes, processes };
  vscodeCache = { at: now, value };
  return value;
}

/**
 * Split "system used" into firmware (wired/kernel), VS Code, the local model
 * servers and everything else. Wired pages already contain the Metal/GPU
 * allocations of the model servers, so those bytes are moved from firmware to
 * the model slice instead of being counted twice.
 */
function computeBreakdown(system, modelsBytes, vscodeBytes) {
  const usedBytes = Number(system.usedBytes) || 0;
  const wiredBytes = Number(system.wiredBytes) || 0;
  const models = Math.max(0, Number(modelsBytes) || 0);
  const vscode = Math.max(0, Number(vscodeBytes) || 0);
  const firmwareBytes = Math.max(0, wiredBytes - models);
  const accountedBytes = firmwareBytes + vscode + models;
  return {
    usedBytes,
    totalBytes: Number(system.totalBytes) || 0,
    modelsBytes: models,
    vscodeBytes: vscode,
    vscodeTotalBytes: vscode + models,
    firmwareBytes,
    otherBytes: Math.max(0, usedBytes - accountedBytes),
    accountedBytes,
  };
}

/**
 * Samples memory usage of the local model services and keeps a short history.
 */
class MemorySampler {
  constructor(options = {}) {
    this.statusProvider = options.statusProvider || (async () => ({}));
    this.intervalMs = util.clamp(options.intervalMs || 2000, 1000, 30000);
    this.historySize = options.historySize || 120;
    this.history = [];
    this.lastSample = null;
    this.timer = null;
    this.sampling = false;
    this.listeners = new Set();
  }

  setInterval(intervalMs) {
    this.intervalMs = util.clamp(intervalMs, 1000, 30000);
    if (this.timer) {
      this.stop();
      this.start();
    }
  }

  onSample(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start() {
    if (this.timer) {
      return;
    }
    this.sample().catch(() => {});
    this.timer = setInterval(() => {
      this.sample().catch(() => {});
    }, this.intervalMs);
    if (this.timer.unref) {
      this.timer.unref();
    }
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async sample() {
    if (this.sampling) {
      return this.lastSample;
    }
    this.sampling = true;
    try {
      const statuses = await this.statusProvider();
      const system = readSystemMemory();
      const processes = [];
      let totalFootprint = 0;
      for (const role of ['autocomplete', 'chat']) {
        const status = statuses[role];
        if (!status) {
          continue;
        }
        const alive = status.pid ? util.isProcessAlive(status.pid) : false;
        const footprint = alive ? readProcessFootprint(status.pid) : null;
        if (footprint) {
          totalFootprint += footprint;
        }
        processes.push({
          role,
          pid: status.pid || null,
          alive,
          healthy: Boolean(status.healthy),
          footprintBytes: footprint,
          model: status.model || null,
          modelPath: status.modelPath || null,
          port: status.port,
          startedAt: status.startedAt || null,
          managed: Boolean(status.managed),
        });
      }
      const sample = {
        timestamp: Date.now(),
        system,
        processes,
        totalFootprintBytes: totalFootprint,
        percentOfSystem: system.totalBytes > 0 ? (totalFootprint / system.totalBytes) * 100 : 0,
        breakdown: computeBreakdown(system, totalFootprint, readVSCodeRss().bytes),
        modelSlices: processes
          .filter((entry) => entry.footprintBytes)
          .map((entry) => ({
            role: entry.role,
            bytes: entry.footprintBytes,
            model: entry.model,
            alive: entry.alive,
          })),
      };
      this.lastSample = sample;
      this.history.push(sample);
      if (this.history.length > this.historySize) {
        this.history.shift();
      }
      for (const listener of this.listeners) {
        try {
          listener(sample);
        } catch {
          /* ignore listener errors */
        }
      }
      return sample;
    } finally {
      this.sampling = false;
    }
  }
}

module.exports = {
  readSystemMemory,
  readProcessFootprint,
  readVSCodeRss,
  computeBreakdown,
  MemorySampler,
  parseSizeToBytes,
};
