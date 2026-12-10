'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const models = require('../src/models');
const helpers = require('./helpers');

test('scanModels finds MLX directories, HF cache snapshots and GGUF files', () => {
  const root = helpers.makeTempDir();
  helpers.makeMlxModel(root, 'Qwen2.5-Coder-1.5B-Instruct-4bit', { hasFim: true, bits: 4 });
  helpers.makeHfCacheModel(root, 'Qwen', 'Qwen2.5-Coder-7B-Instruct', { hiddenSize: 3584 });
  helpers.writeFile(path.join(root, 'unsloth--gemma-3-4b-it-GGUF', 'gemma-3-4b-it-Q4_K_M.gguf'), 'gguf');

  const result = models.scanModels({ roots: [root] });
  assert.ok(result.scannedAt > 0);
  assert.strictEqual(result.roots.length, 1);
  assert.strictEqual(result.roots[0].exists, true);

  const mlx = result.models.filter((model) => model.format === 'mlx');
  const gguf = result.models.filter((model) => model.format === 'gguf');
  assert.strictEqual(mlx.length, 2);
  assert.strictEqual(gguf.length, 1);

  const coder = mlx.find((model) => model.id.includes('Qwen2.5-Coder-1.5B'));
  assert.ok(coder, 'coder model found');
  assert.strictEqual(coder.startable, true);
  assert.strictEqual(coder.hasFim, true);
  assert.strictEqual(coder.quant, '4-bit');
  assert.strictEqual(coder.contextLength, 32768);
  assert.ok(coder.sizeBytes > 0);
  assert.ok(coder.paramsLabel, 'params estimate present');

  const hf = mlx.find((model) => model.name.includes('Qwen/Qwen2.5-Coder-7B-Instruct'));
  assert.ok(hf, 'HF cache model found');
  assert.strictEqual(hf.startable, true);

  assert.strictEqual(gguf[0].startable, false);
  assert.strictEqual(gguf[0].format, 'gguf');
});

test('scanModels recommends a FIM-capable coder model for autocomplete', () => {
  const root = helpers.makeTempDir();
  // Non-FIM instruct model should lose against a FIM coder of similar size.
  helpers.makeMlxModel(root, 'Qwen3-4B-Instruct-2507-4bit', { hasFim: false, hiddenSize: 2560, sizeBytes: 2.4e9 });
  helpers.makeMlxModel(root, 'Qwen2.5-Coder-1.5B-Instruct-4bit', { hasFim: true, hiddenSize: 1536, sizeBytes: 1.1e9 });

  const result = models.scanModels({ roots: [root] });
  assert.ok(result.recommended.autocomplete, 'autocomplete recommendation exists');
  assert.ok(result.recommended.autocomplete.id.includes('Qwen2.5-Coder-1.5B'));
  const chatRecommendation = result.recommended.chat;
  assert.ok(chatRecommendation, 'chat recommendation exists');
});

test('scanModels tolerates missing roots', () => {
  const result = models.scanModels({ roots: ['/nonexistent/path/for/models'] });
  assert.strictEqual(result.models.length, 0);
  assert.strictEqual(result.roots[0].exists, false);
});

test('scanModels skips directories without weights', () => {
  const root = helpers.makeTempDir();
  const dir = path.join(root, 'broken-model');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), '{}');
  const result = models.scanModels({ roots: [root] });
  assert.strictEqual(result.models.find((model) => model.id === dir), undefined);
});
