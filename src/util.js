'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

const isWindows = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';

/** Expand `~`, `~/x` and `${home}` in a user-supplied path. */
function expandHome(value) {
  if (!value) {
    return '';
  }
  let out = String(value).trim();
  if (!out) {
    return '';
  }
  out = out.replace(/^\$\{home\}(?=$|[\\/])/i, os.homedir());
  out = out.replace(/^~(?=$|[\\/])/, os.homedir());
  out = out.replace(/\$\{home\}/gi, os.homedir());
  return path.normalize(out);
}

function pathExists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function mkdirp(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
  return dir;
}

function readJsonFile(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function statSafe(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Format bytes as a human readable string. */
function formatBytes(bytes, decimals = 1) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit >= 3 ? 2 : decimals)} ${units[unit]}`;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return '—';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}h ${m}m`;
  }
  if (m > 0) {
    return `${m}m ${s}s`;
  }
  return `${s}s`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Common locations that GUI-launched VS Code may be missing from PATH. */
function extraPathDirs() {
  const home = os.homedir();
  const dirs = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.pyenv', 'shims'),
    path.join(home, 'miniconda3', 'bin'),
    path.join(home, 'anaconda3', 'bin'),
  ];
  if (isWindows) {
    dirs.push(
      path.join(home, 'AppData', 'Local', 'Programs', 'Python', 'Python312'),
      'C:\\Python312',
    );
  }
  return dirs;
}

function pathEntries() {
  const entries = (process.env.PATH || '')
    .split(isWindows ? ';' : ':')
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set([...entries, ...extraPathDirs()])];
}

/** Resolve a bare executable name against PATH plus common locations. */
function which(name, extraDirs = []) {
  if (!name) {
    return null;
  }
  if (path.isAbsolute(name)) {
    return isFile(name) && isExecutable(name) ? name : null;
  }
  const candidates = [];
  for (const dir of [...pathEntries(), ...extraDirs]) {
    candidates.push(path.join(dir, name));
    if (isWindows) {
      candidates.push(path.join(dir, `${name}.exe`), path.join(dir, `${name}.cmd`), path.join(dir, `${name}.bat`));
    }
  }
  for (const candidate of candidates) {
    if (isFile(candidate) && isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isExecutable(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) {
      return false;
    }
    return isWindows ? true : (stat.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

/**
 * Locate a Python interpreter that can import mlx_lm.
 * Order: explicit setting > active VIRTUAL_ENV > ~/.venvs/<name>/bin/python > PATH python3/python.
 */
function resolvePython(explicitPath, workspaceDir) {
  const tried = [];
  const candidates = [];
  if (explicitPath) {
    const expanded = expandHome(explicitPath);
    candidates.push(expanded);
    if (!path.isAbsolute(expanded)) {
      const found = which(expanded);
      if (found) {
        candidates.push(found);
      }
    }
    tried.push(expanded);
  }
  if (process.env.VIRTUAL_ENV) {
    const venvPython = path.join(process.env.VIRTUAL_ENV, isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python');
    candidates.push(venvPython);
  }
  const venvsDir = path.join(os.homedir(), '.venvs');
  if (isDir(venvsDir)) {
    try {
      for (const name of fs.readdirSync(venvsDir)) {
        candidates.push(path.join(venvsDir, name, isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python'));
      }
    } catch {
      /* ignore */
    }
  }
  for (const current of [workspaceDir, os.homedir()]) {
    if (!current) {
      continue;
    }
    candidates.push(path.join(current, '.venv', isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python'));
  }
  for (const name of isWindows ? ['python.exe', 'python3.exe', 'py.exe'] : ['python3', 'python']) {
    const found = which(name);
    if (found) {
      candidates.push(found);
    }
  }
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    const expanded = path.isAbsolute(candidate) ? candidate : expandHome(candidate);
    if (!pathExists(expanded)) {
      tried.push(expanded);
      continue;
    }
    if (canImportMlx(expanded)) {
      return { path: expanded, importable: true, tried };
    }
    tried.push(expanded);
  }
  const fallback = candidates.find((candidate) => candidate && pathExists(candidate));
  if (fallback) {
    return { path: path.isAbsolute(fallback) ? fallback : expandHome(fallback), importable: false, tried };
  }
  return { path: null, importable: false, tried };
}

function canImportMlx(pythonPath) {
  if (!pythonPath) {
    return false;
  }
  const result = spawnSync(pythonPath, ['-c', 'import mlx_lm, sys; sys.exit(0)'], {
    timeout: 15000,
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  return result.status === 0;
}

function pythonVersion(pythonPath) {
  const result = spawnSync(pythonPath, ['--version'], { timeout: 10000, encoding: 'utf8' });
  return `${result.stdout || ''}${result.stderr || ''}`.trim() || 'unknown';
}

function httpRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (error) {
      reject(error);
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    const payload = options.body ? Buffer.from(options.body) : null;
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const request = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method || 'GET',
        headers,
        timeout: options.timeout || 5000,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not json */
          }
          if (response.statusCode >= 200 && response.statusCode < 300) {
            resolve({ status: response.statusCode, json, text, headers: response.headers });
          } else {
            const error = new Error(`HTTP ${response.statusCode}: ${text.slice(0, 200)}`);
            error.status = response.statusCode;
            error.body = text;
            reject(error);
          }
        });
      },
    );
    request.on('timeout', () => {
      request.destroy(new Error(`Timeout after ${options.timeout || 5000}ms: ${url}`));
    });
    request.on('error', reject);
    if (payload) {
      request.write(payload);
    }
    request.end();
  });
}

function getJson(url, timeout = 3000) {
  return httpRequest(url, { method: 'GET', timeout });
}

function postJson(url, body, timeout = 60000) {
  return httpRequest(url, { method: 'POST', body: JSON.stringify(body), timeout });
}

/** True when an OpenAI-compatible /v1/models endpoint answers. */
async function probeHealth(baseUrl, timeout = 1200) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  try {
    const result = await getJson(`${base}/models`, timeout);
    return Array.isArray(result.json?.data);
  } catch {
    return false;
  }
}

async function waitForHealth(baseUrl, timeoutMs = 60000, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      await getJson(`${String(baseUrl).replace(/\/+$/, '')}/models`, 1500);
      return true;
    } catch (error) {
      lastError = error;
      await sleep(intervalMs);
    }
  }
  if (lastError) {
    throw new Error(`服务在 ${Math.round(timeoutMs / 1000)}s 内未就绪: ${lastError.message}`);
  }
  return false;
}

/** Spawn a detached background service, writing stdout/stderr to a log file. */
function spawnDetached(command, args, options = {}) {
  const logFile = options.logFile;
  if (logFile) {
    mkdirp(path.dirname(logFile));
  }
  let out = 'ignore';
  let err = 'ignore';
  if (logFile) {
    const fd = fs.openSync(logFile, 'a');
    out = fd;
    err = fd;
  }
  const child = spawn(command, args, {
    cwd: options.cwd || os.homedir(),
    detached: true,
    stdio: ['ignore', out, err],
    env: { ...process.env, ...(options.env || {}) },
    windowsHide: true,
  });
  child.unref();
  if (typeof out === 'number') {
    try {
      fs.closeSync(out);
    } catch {
      /* ignore */
    }
  }
  return { pid: child.pid, child };
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeout || 10000,
    env: { ...process.env, ...(options.env || {}) },
    windowsHide: true,
  });
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error ? String(result.error.message) : null,
  };
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killProcess(pid, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!isProcessAlive(pid)) {
      resolve(true);
      return;
    }
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      resolve(false);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      if (!isProcessAlive(pid)) {
        clearInterval(timer);
        resolve(true);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* ignore */
        }
        resolve(!isProcessAlive(pid));
      }
    }, 200);
  });
}

/** Replace `${name}` placeholders in a user command template. */
function fillTemplate(template, values) {
  return String(template || '').replace(/\$\{(\w+)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      return String(values[key]);
    }
    return match;
  });
}

/** Recursively list files (bounded depth) so a directory listing never explodes. */
function listFilesBounded(dir, maxDepth = 3, maxEntries = 20000) {
  const results = [];
  const queue = [{ dir, depth: 0 }];
  while (queue.length > 0 && results.length < maxEntries) {
    const { dir: current, depth } = queue.shift();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth && !entry.name.startsWith('.')) {
          queue.push({ dir: full, depth: depth + 1 });
        }
      } else if (entry.isFile()) {
        results.push(full);
        if (results.length >= maxEntries) {
          break;
        }
      }
    }
  }
  return results;
}

module.exports = {
  isWindows,
  isMac,
  isLinux,
  expandHome,
  pathExists,
  isFile,
  isDir,
  mkdirp,
  readJsonFile,
  statSafe,
  sleep,
  clamp,
  formatBytes,
  formatDuration,
  escapeHtml,
  which,
  pathEntries,
  resolvePython,
  canImportMlx,
  pythonVersion,
  httpRequest,
  getJson,
  postJson,
  probeHealth,
  waitForHealth,
  spawnDetached,
  runCommand,
  isProcessAlive,
  killProcess,
  fillTemplate,
  listFilesBounded,
};
