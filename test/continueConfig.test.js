'use strict';

const test = require('node:test');
const assert = require('assert');

const continueConfig = require('../src/continueConfig');

const FIM = '<|fim_prefix|>{{prefix}}<|fim_suffix|>{{suffix}}<|fim_middle|>';

function spec() {
  return {
    autocomplete: {
      model: 'default_model',
      provider: 'lmstudio',
      apiBase: 'http://127.0.0.1:1235/v1',
      contextTokens: 8192,
      fimTemplate: FIM,
      legacyEndpoint: true,
    },
    chat: {
      model: 'default_model',
      provider: 'lmstudio',
      apiBase: 'http://127.0.0.1:1234/v1',
      contextTokens: 4096,
    },
  };
}

const EXISTING = `name: Local Assistant
version: 0.0.1
schema: v1
models:
  # local completion model
  - name: Qwen2.5-Coder-1.5B-Instruct-4bit
    provider: lmstudio
    model: qwen2.5-coder-1.5b-instruct
    roles:
      - autocomplete
    apiBase: http://127.0.0.1:1234/v1
    contextLength: 4096
    useLegacyCompletionsEndpoint: true
  - name: Qwen3-4B-Instruct-2507-4bit
    provider: lmstudio
    model: qwen3-4b
    roles:
      - chat
      - edit
    apiBase: http://127.0.0.1:1234/v1
    contextLength: 8192
context:
  - provider: code
  - provider: docs
`;

test('patchContinueYaml creates a complete config from empty text', () => {
  const result = continueConfig.patchContinueYaml('', spec());
  assert.ok(result.text.startsWith('name:'), 'header inserted first');
  assert.ok(result.text.includes('models:'));
  assert.ok(result.text.includes('name: Local Autocomplete'));
  assert.ok(result.text.includes('name: Local Chat'));
  assert.ok(result.text.includes('apiBase: http://127.0.0.1:1235/v1'));
  assert.ok(result.text.includes('maxPromptTokens: 8192'));
  assert.ok(result.text.includes(FIM) || result.text.includes('fim_prefix'));
  assert.ok(!result.text.startsWith('\n'), 'no leading blank line');
});

test('patchContinueYaml updates existing entries and keeps comments', () => {
  const result = continueConfig.patchContinueYaml(EXISTING, spec());
  assert.ok(result.text.includes('# local completion model'), 'comment kept');
  assert.ok(result.text.includes('apiBase: http://127.0.0.1:1235/v1'), 'autocomplete apiBase updated');
  assert.ok(result.text.includes('maxPromptTokens: 8192'));
  assert.ok(result.text.includes('promptTemplates:'));
  assert.ok(result.text.includes('useLegacyCompletionsEndpoint: true'));
  // Chat entry context changed, unrelated top-level config kept.
  assert.ok(result.text.includes('contextLength: 4096'));
  assert.ok(result.text.includes('context:\n  - provider: code'), 'other blocks untouched');
  assert.ok(result.text.includes('version: 0.0.1'), 'existing header untouched');
  assert.ok(result.text.includes('      - edit'), 'chat roles kept');
});

test('patchContinueYaml is idempotent', () => {
  const first = continueConfig.patchContinueYaml(EXISTING, spec());
  const second = continueConfig.patchContinueYaml(first.text, spec());
  assert.strictEqual(second.text, first.text);
});

test('patchContinueYaml preserves CRLF line endings', () => {
  const crlf = EXISTING.replace(/\n/g, '\r\n');
  const result = continueConfig.patchContinueYaml(crlf, spec());
  assert.ok(result.text.includes('\r\n'));
  assert.ok(!/[^\r]\n/.test(result.text.replace(/\r\n/g, '')), 'no bare LF introduced');
});

test('normalizeContext clamps to 4096-16384', () => {
  assert.strictEqual(continueConfig.normalizeContext(2000), 4096);
  assert.strictEqual(continueConfig.normalizeContext(32000), 16384);
  assert.strictEqual(continueConfig.normalizeContext(8192.4), 8192);
  assert.strictEqual(continueConfig.normalizeContext('bad', 8192), 8192);
  assert.strictEqual(continueConfig.normalizeContext(null, 4096), 4096);
});

test('fimTemplateFor returns a plain template when the model has no FIM tokens', () => {
  const plain = continueConfig.fimTemplateFor(false);
  assert.ok(plain.includes('{{prefix}}'));
  assert.ok(!plain.includes('fim_prefix'));
});

test('patchContinueYaml adds a missing models block before other top-level keys', () => {
  const text = 'name: Existing\nversion: 1.0.0\nschema: v1\ncontext:\n  - provider: code\n';
  const result = continueConfig.patchContinueYaml(text, { autocomplete: spec().autocomplete });
  assert.ok(result.text.includes('models:'));
  const modelsIndex = result.text.indexOf('models:');
  const contextIndex = result.text.indexOf('context:');
  assert.ok(modelsIndex < contextIndex, 'models block added before context');
});

test('patchContinueJson updates legacy JSON configs', () => {
  const text = JSON.stringify({
    models: [
      { title: 'Local Autocomplete', provider: 'ollama', roles: ['autocomplete'], model: 'old' },
    ],
  });
  const result = continueConfig.patchContinueJson(text, spec());
  const parsed = JSON.parse(result.text);
  const entry = parsed.models[0];
  assert.strictEqual(entry.provider, 'ollama', 'existing provider kept');
  assert.strictEqual(entry.model, 'default_model');
  assert.strictEqual(entry.apiBase, 'http://127.0.0.1:1235/v1');
  assert.strictEqual(entry.contextLength, 8192);
  assert.strictEqual(entry.useLegacyCompletionsEndpoint, true);
  assert.ok(entry.completionOptions.maxPromptTokens > 0);
  assert.strictEqual(parsed.models.length, 2, 'chat entry created');
});
