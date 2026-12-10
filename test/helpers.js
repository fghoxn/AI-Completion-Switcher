'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function makeTempDir(prefix = 'acs-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function writeJson(file, value) {
  writeFile(file, JSON.stringify(value, null, 2));
}

/** Create a plausible MLX model directory. */
function makeMlxModel(root, name, options = {}) {
  const dir = path.join(root, name);
  const bits = options.bits || 4;
  writeJson(path.join(dir, 'config.json'), {
    model_type: 'qwen2',
    hidden_size: options.hiddenSize || 1536,
    intermediate_size: 8960,
    num_hidden_layers: options.layers || 28,
    num_attention_heads: 12,
    num_key_value_heads: 2,
    vocab_size: 151936,
    max_position_embeddings: options.contextLength || 32768,
    quantization: { group_size: 64, bits },
  });
  writeJson(path.join(dir, 'tokenizer_config.json'), {
    tokenizer_class: options.tokenizerClass || 'Qwen2Tokenizer',
    added_tokens_decoder: options.hasFim ? { '1': { content: '<|fim_prefix|>' } } : {},
  });
  if (options.hasFim) {
    writeFile(
      path.join(dir, 'tokenizer.json'),
      JSON.stringify({ added_tokens: [{ content: '<|fim_prefix|>' }, { content: '<|fim_suffix|>' }, { content: '<|fim_middle|>' }] }),
    );
  }
  const weightsFile = path.join(dir, 'model.safetensors');
  writeFile(weightsFile, '');
  fs.truncateSync(weightsFile, options.sizeBytes || 1024);
  return dir;
}

/** Create a Hugging Face cache-style model (models--org--name/snapshots/hash). */
function makeHfCacheModel(root, org, name, options = {}) {
  const base = path.join(root, `models--${org}--${name}`, 'snapshots', options.hash || 'abc123def456');
  writeJson(path.join(base, 'config.json'), {
    model_type: 'qwen2',
    hidden_size: options.hiddenSize || 3584,
    num_hidden_layers: options.layers || 28,
    vocab_size: 152064,
    max_position_embeddings: options.contextLength || 32768,
    quantization: { group_size: 64, bits: 4 },
  });
  const weightsFile = path.join(base, 'model.safetensors');
  writeFile(weightsFile, '');
  fs.truncateSync(weightsFile, options.sizeBytes || 2048);
  return base;
}

module.exports = { makeTempDir, writeFile, writeJson, makeMlxModel, makeHfCacheModel };
