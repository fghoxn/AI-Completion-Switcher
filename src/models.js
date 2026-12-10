'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('./util');

const DEFAULT_ROOTS = [
  '~/models',
  '~/.lmstudio/models',
  '~/.cache/lm-studio/models',
  '~/.cache/huggingface/hub',
];

const MAX_DEPTH = 4;
const MAX_ENTRIES = 4000;

function normalizeName(name) {
  let out = String(name || '').trim();
  if (out.startsWith('models--')) {
    out = out.slice('models--'.length).replace(/--/g, '/');
  }
  return out;
}

/** Resolve user-configured model roots, expanding ~ and deduplicating. */
function resolveRoots(configured) {
  const list = Array.isArray(configured) && configured.length > 0 ? configured : DEFAULT_ROOTS;
  const seen = new Set();
  const roots = [];
  for (const item of list) {
    const expanded = util.expandHome(item);
    if (!expanded) {
      continue;
    }
    if (seen.has(expanded)) {
      continue;
    }
    seen.add(expanded);
    roots.push({ root: expanded, exists: util.isDir(expanded) });
  }
  return roots;
}

function readConfig(dir) {
  const file = path.join(dir, 'config.json');
  if (!util.isFile(file)) {
    return null;
  }
  return util.readJsonFile(file, null);
}

function safeStat(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

/** List direct children, following symlinks for HF snapshots. */
function readEntries(dir) {
  try {
    return fs.readdirSync(dir).map((name) => {
      const full = path.join(dir, name);
      const stat = safeStat(full);
      return {
        name,
        full,
        isDir: Boolean(stat && stat.isDirectory()),
        isFile: Boolean(stat && stat.isFile()),
        size: stat ? stat.size : 0,
        mtimeMs: stat ? stat.mtimeMs : 0,
      };
    });
  } catch {
    return [];
  }
}

function weightFiles(entries) {
  return entries.filter(
    (entry) =>
      entry.isFile &&
      (entry.name.endsWith('.safetensors') || entry.name.endsWith('.gguf') || entry.name.endsWith('.bin')),
  );
}

function hasConfig(entries) {
  return entries.some((entry) => entry.name === 'config.json' && entry.isFile);
}

function detectTokenizerFim(dir) {
  for (const candidate of ['tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json']) {
    const file = path.join(dir, candidate);
    if (!util.isFile(file)) {
      continue;
    }
    try {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('fim_prefix') || content.includes('<|fim_prefix|>') || content.includes('fim-prefix')) {
        return true;
      }
    } catch {
      /* ignore */
    }
  }
  return false;
}

function quantFromConfig(config, dirName) {
  const quant = config && (config.quantization || config.quantization_config || config.text_config?.quantization);
  if (quant && Number.isFinite(quant.bits)) {
    return `${quant.bits}-bit`;
  }
  const match = /(\d+)\s*-?\s*bit/i.exec(dirName || '');
  if (match) {
    return `${match[1]}-bit`;
  }
  if (/\bfp16\b|\bfloat16\b/i.test(dirName || '')) {
    return '16-bit';
  }
  if (/\bbf16\b/i.test(dirName || '')) {
    return '16-bit';
  }
  return 'unknown';
}

function estimateParams(config) {
  if (!config) {
    return null;
  }
  const hidden = Number(config.hidden_size || config.text_config?.hidden_size || 0);
  const layers = Number(config.num_hidden_layers || config.text_config?.num_hidden_layers || 0);
  const vocab = Number(config.vocab_size || config.text_config?.vocab_size || 152064);
  if (hidden > 0 && layers > 0) {
    const params = 12 * layers * hidden * hidden + 2 * vocab * hidden;
    return params;
  }
  return null;
}

function contextLength(config) {
  const candidates = [
    config?.max_position_embeddings,
    config?.text_config?.max_position_embeddings,
    config?.max_sequence_length,
    config?.text_config?.max_sequence_length,
    config?.seq_length,
  ];
  for (const candidate of candidates) {
    if (Number.isFinite(candidate) && candidate > 0) {
      return Number(candidate);
    }
  }
  return null;
}

function classify(name) {
  const lower = String(name || '').toLowerCase();
  return {
    instruct: /instruct|-it\b|chat/.test(lower),
    chat: /instruct|chat/.test(lower),
    coder: /coder|code/.test(lower),
    base: !/instruct|chat|-it\b/.test(lower),
  };
}

/** Build a model entry from a directory that contains config.json + weights. */
function buildModelEntry(dir, displayName, config, entries) {
  const weights = weightFiles(entries);
  const sizeBytes = weights.reduce((sum, entry) => sum + entry.size, 0);
  const mtimeMs = weights.reduce((max, entry) => Math.max(max, entry.mtimeMs), 0);
  const name = normalizeName(displayName || path.basename(dir));
  const quant = quantFromConfig(config, name);
  const params = estimateParams(config);
  const ctx = contextLength(config);
  const flags = classify(name);
  const hasFim = detectTokenizerFim(dir);
  const model = {
    id: dir,
    path: dir,
    name,
    dirName: path.basename(dir),
    format: 'mlx',
    startable: weights.some((entry) => entry.name.endsWith('.safetensors') || entry.name.endsWith('.bin')),
    sizeBytes,
    quant,
    paramsEstimate: params,
    paramsLabel: params ? `≈${(params / 1e9).toFixed(1)}B` : null,
    contextLength: ctx,
    hasFim,
    isInstruct: flags.instruct,
    isChat: flags.chat,
    isCoder: flags.coder,
    isBase: flags.base,
    mtimeMs,
    layers: Number(config?.num_hidden_layers || config?.text_config?.num_hidden_layers || 0) || null,
  };
  model.label = formatLabel(model);
  return model;
}

function buildGgufEntry(file, displayName) {
  const stat = safeStat(file);
  const name = normalizeName(displayName || path.basename(file, path.extname(file)));
  const quantMatch = /((?:I?Q\d|Q\d|F16|BF16|F32)[_\w\d]*)/i.exec(path.basename(file));
  const model = {
    id: file,
    path: file,
    name,
    dirName: path.basename(file),
    format: 'gguf',
    startable: false,
    sizeBytes: stat ? stat.size : 0,
    quant: quantMatch ? quantMatch[1].toUpperCase() : 'unknown',
    paramsEstimate: /(\d+(?:\.\d+)?)b/i.test(name) ? Number(/(\d+(?:\.\d+)?)b/i.exec(name)[1]) * 1e9 : null,
    paramsLabel: null,
    contextLength: null,
    hasFim: false,
    isInstruct: true,
    isChat: true,
    isCoder: /coder|code/i.test(name),
    isBase: false,
    mtimeMs: stat ? stat.mtimeMs : 0,
    layers: null,
  };
  if (model.paramsEstimate) {
    model.paramsLabel = `≈${(model.paramsEstimate / 1e9).toFixed(1)}B`;
  }
  model.label = formatLabel(model);
  return model;
}

function formatLabel(model) {
  const parts = [model.name];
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
  if (model.format === 'gguf') {
    meta.push('GGUF');
  }
  if (meta.length > 0) {
    parts.push(`(${meta.join(', ')})`);
  }
  return parts.join(' ');
}

/** Recommendation score per role. Higher is better. */
function scoreFor(model, role) {
  let score = 0;
  const reasons = [];
  if (role === 'autocomplete') {
    if (!model.startable) {
      return { score: -1000, reasons: ['不是 MLX 目录，无法由插件启动'] };
    }
    if (model.hasFim) {
      score += 18;
      reasons.push('FIM 模板');
    }
    if (model.isCoder) {
      score += 12;
      reasons.push('代码模型');
    }
    if (model.isInstruct) {
      score -= 14;
      reasons.push('指令微调（补全偏弱）');
    } else if (model.isBase) {
      score += 6;
      reasons.push('基础模型');
    }
    if (model.sizeBytes > 0 && model.sizeBytes <= 2.5e9) {
      score += 14;
      reasons.push('体积小、延迟低');
    } else if (model.sizeBytes > 0 && model.sizeBytes <= 4.5e9) {
      score += 8;
    } else if (model.sizeBytes > 8e9) {
      score -= 12;
      reasons.push('体积大、延迟高');
    }
    if (model.quant.includes('4-bit')) {
      score += 8;
    }
    if (model.contextLength && model.contextLength >= 16384) {
      score += 4;
    }
    return { score, reasons };
  }
  // chat
  if (!model.startable) {
    return { score: -1000, reasons: ['不是 MLX 目录，无法由插件启动'] };
  }
  if (model.isInstruct || model.isChat) {
    score += 20;
    reasons.push('对话/指令模型');
  } else if (model.isBase) {
    score -= 20;
    reasons.push('基础模型，不适合对话');
  }
  if (model.isCoder) {
    score += 6;
    reasons.push('代码模型');
  }
  if (model.sizeBytes >= 1.8e9 && model.sizeBytes <= 5e9) {
    score += 10;
    reasons.push('体量平衡');
  } else if (model.sizeBytes < 1e9) {
    score += 2;
  } else if (model.sizeBytes > 12e9) {
    score -= 10;
    reasons.push('体积大');
  }
  if (model.contextLength && model.contextLength >= 16384) {
    score += 6;
    reasons.push('长上下文');
  }
  if (model.quant.includes('4-bit')) {
    score += 4;
  }
  return { score, reasons };
}

function annotate(models) {
  for (const model of models) {
    model.recommendation = {
      autocomplete: scoreFor(model, 'autocomplete'),
      chat: scoreFor(model, 'chat'),
    };
    model.label = formatLabel(model);
  }
  return models;
}

function recommendedFor(models, role) {
  const startable = models.filter((model) => model.startable);
  if (startable.length === 0) {
    return null;
  }
  const ranked = [...startable].sort((a, b) => b.recommendation[role].score - a.recommendation[role].score);
  const best = ranked[0];
  return best.recommendation[role].score >= 30 ? best : null;
}

function dedupe(models) {
  const seen = new Map();
  for (const model of models) {
    let key = model.path;
    try {
      key = fs.realpathSync(model.path);
    } catch {
      /* use path */
    }
    const existing = seen.get(key);
    if (!existing || existing.sizeBytes < model.sizeBytes) {
      seen.set(key, model);
    }
  }
  return [...seen.values()];
}

/**
 * Walk the configured roots and return every locally available model.
 * @param {{roots?: string[], maxDepth?: number}} options
 */
function scanModels(options = {}) {
  const roots = resolveRoots(options.roots);
  const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : MAX_DEPTH;
  const models = [];
  const errors = [];
  let visited = 0;

  function walk(dir, depth, displayName) {
    if (visited >= MAX_ENTRIES || depth > maxDepth) {
      return;
    }
    visited += 1;
    const entries = readEntries(dir);
    if (entries.length === 0) {
      return;
    }
    const weights = weightFiles(entries);
    const config = hasConfig(entries) ? readConfig(dir) : null;
    const mlxWeights = weights.filter((entry) => entry.name.endsWith('.safetensors') || entry.name.endsWith('.bin'));
    const ggufWeights = weights.filter((entry) => entry.name.endsWith('.gguf'));

    // A model directory: config.json plus MLX weights.
    if (config && mlxWeights.length > 0) {
      try {
        models.push(buildModelEntry(dir, displayName || path.basename(dir), config, entries));
      } catch (error) {
        errors.push({ path: dir, message: String(error.message || error) });
      }
      return; // Do not descend into a model directory.
    }

    // A model directory without config.json but with safetensors (rare).
    if (!config && mlxWeights.length > 0 && mlxWeights.length === weights.length) {
      try {
        models.push(buildModelEntry(dir, displayName || path.basename(dir), {}, entries));
      } catch (error) {
        errors.push({ path: dir, message: String(error.message || error) });
      }
      return;
    }

    // GGUF bundles: record each file.
    if (ggufWeights.length > 0) {
      for (const entry of ggufWeights) {
        try {
          models.push(buildGgufEntry(entry.full, displayName || path.basename(dir)));
        } catch (error) {
          errors.push({ path: entry.full, message: String(error.message || error) });
        }
      }
      if (config && mlxWeights.length === 0) {
        return;
      }
    }

    // Hugging Face cache layout: models--org--name/snapshots/<rev>
    for (const entry of entries) {
      if (!entry.isDir) {
        continue;
      }
      if (entry.name.startsWith('.') || entry.name === 'blobs' || entry.name === 'refs') {
        continue;
      }
      if (entry.name.startsWith('models--')) {
        walk(entry.full, depth + 1, normalizeName(entry.name));
        continue;
      }
      if (entry.name === 'snapshots') {
        const revisions = readEntries(entry.full).filter((rev) => rev.isDir);
        for (const revision of revisions) {
          walk(revision.full, depth + 1, displayName);
        }
        continue;
      }
      walk(entry.full, depth + 1, depth === 0 ? null : displayName);
    }
  }

  for (const { root, exists } of roots) {
    if (!exists) {
      continue;
    }
    // A configured root may itself be a model directory.
    walk(root, 0, null);
  }

  const unique = annotate(dedupe(models)).sort((a, b) => a.name.localeCompare(b.name));
  return {
    scannedAt: Date.now(),
    roots,
    models: unique,
    errors,
    recommended: {
      autocomplete: recommendedFor(unique, 'autocomplete'),
      chat: recommendedFor(unique, 'chat'),
    },
  };
}

/** Find a model by its path (or path prefix) inside a scan result. */
function findModel(models, target) {
  if (!target) {
    return null;
  }
  const normalized = util.expandHome(target);
  return (
    models.find((model) => model.path === normalized || model.id === normalized) ||
    models.find((model) => model.path.startsWith(normalized) || normalized.startsWith(model.path)) ||
    null
  );
}

module.exports = {
  DEFAULT_ROOTS,
  resolveRoots,
  scanModels,
  findModel,
  formatLabel,
  scoreFor,
};
