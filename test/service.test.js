'use strict';

const test = require('node:test');
const assert = require('assert');
const path = require('path');

const service = require('../src/service');
const helpers = require('./helpers');

function makeManager(overrides = {}) {
  const dir = helpers.makeTempDir();
  const baseConfig = {
    serviceMode: 'managed',
    python: { path: '/usr/bin/python3', importable: true },
    extraArgs: [],
    startCommand: '',
    stopCommand: '',
    ports: { autocomplete: 1235, chat: 1234 },
    apiBases: { autocomplete: 'http://127.0.0.1:1235/v1', chat: 'http://127.0.0.1:1234/v1' },
    ...overrides,
  };
  return new service.ServiceManager({
    stateFile: path.join(dir, 'services.json'),
    logDir: path.join(dir, 'logs'),
    getConfig: () => baseConfig,
    log: () => {},
  });
}

test('buildStartCommand builds a direct mlx_lm invocation in managed mode', () => {
  const manager = makeManager();
  const command = manager.buildStartCommand('autocomplete', '/models/qwen');
  assert.strictEqual(command.shell, false);
  assert.strictEqual(command.command, '/usr/bin/python3');
  assert.deepStrictEqual(command.args.slice(0, 7), [
    '-m',
    'mlx_lm',
    'server',
    '--model',
    '/models/qwen',
    '--host',
    '127.0.0.1',
  ]);
  assert.strictEqual(command.args[7], '--port');
  assert.strictEqual(command.args[8], '1235');
});

test('buildStartCommand appends extra arguments', () => {
  const manager = makeManager({ extraArgs: ['--max-tokens', '1024'] });
  const command = manager.buildStartCommand('chat', '/models/chat');
  assert.ok(command.args.includes('--max-tokens'));
  assert.ok(command.args.includes('1024'));
});

test('buildStartCommand supports external shell commands', () => {
  const manager = makeManager({
    serviceMode: 'external',
    startCommand: 'launchctl kickstart -k gui/501/${role} # ${port} ${model}',
  });
  const command = manager.buildStartCommand('autocomplete', '/models/qwen');
  assert.strictEqual(command.shell, true);
  assert.ok(command.command.includes('kickstart'));
  assert.ok(command.command.includes('1235'));
  assert.ok(command.command.includes('/models/qwen'));
});

test('buildStartCommand rejects external commands without a startCommand', () => {
  const manager = makeManager({ serviceMode: 'external' });
  assert.throws(() => manager.buildStartCommand('autocomplete', '/models/qwen'));
});

test('buildStartCommand rejects a remote apiBase in managed mode', () => {
  const manager = makeManager({
    apiBases: { autocomplete: 'https://remote.example.com/v1', chat: 'http://127.0.0.1:1234/v1' },
  });
  assert.throws(() => manager.buildStartCommand('autocomplete', '/models/qwen'));
});

test('buildStartCommand requires an importable python for managed mode', () => {
  const manager = makeManager({ python: { path: '/usr/bin/python3', importable: false } });
  assert.throws(() => manager.buildStartCommand('autocomplete', '/models/qwen'), /mlx-lm/);
});

test('readState defaults to an empty roles map', () => {
  const manager = makeManager();
  assert.deepStrictEqual(manager.readState(), { roles: {} });
});
