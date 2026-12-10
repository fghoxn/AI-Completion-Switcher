'use strict';

const test = require('node:test');
const assert = require('assert');

const memory = require('../src/memory');

test('parseSizeToBytes parses sysctl swap formats', () => {
  assert.strictEqual(memory.parseSizeToBytes('2048.00M'), 2147483648);
  assert.strictEqual(memory.parseSizeToBytes('1.5G'), Math.round(1.5 * 1024 ** 3));
  assert.strictEqual(memory.parseSizeToBytes('n/a'), null);
});

test('readSystemMemory reports a plausible snapshot', () => {
  const snapshot = memory.readSystemMemory();
  assert.ok(snapshot.totalBytes > 0, 'total memory detected');
  assert.ok(snapshot.usedBytes >= 0);
  assert.ok(snapshot.percent >= 0 && snapshot.percent <= 100);
  assert.ok(Array.isArray(snapshot.cores) || typeof snapshot.cores === 'number' || snapshot.cores === undefined);
});

test('MemorySampler samples processes and keeps bounded history', async () => {
  const statuses = {
    autocomplete: { pid: process.pid, healthy: true, port: 1235, model: 'test-model', modelPath: '/tmp/model' },
    chat: { pid: null, healthy: false, port: 1234 },
  };
  const sampler = new memory.MemorySampler({
    intervalMs: 1000,
    historySize: 2,
    statusProvider: async () => statuses,
  });
  const sample = await sampler.sample();
  assert.strictEqual(sample.processes.length, 2);
  assert.strictEqual(sample.processes[0].role, 'autocomplete');
  assert.ok(sample.processes[0].alive, 'own pid is alive');
  assert.strictEqual(sample.processes[1].alive, false);
  assert.ok(sample.system.totalBytes > 0);
  assert.ok(sample.totalFootprintBytes >= 0);
  assert.strictEqual(sampler.history.length, 1);

  await sampler.sample();
  await sampler.sample();
  assert.strictEqual(sampler.history.length, 2, 'history capped');
});
