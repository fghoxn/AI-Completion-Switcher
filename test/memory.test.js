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

test('computeBreakdown splits used memory without double counting models', () => {
  const system = { totalBytes: 16 * 1024 ** 3, usedBytes: 10 * 1024 ** 3, wiredBytes: 2 * 1024 ** 3 };
  const breakdown = memory.computeBreakdown(system, 1024 ** 3, 2 * 1024 ** 3);
  assert.strictEqual(breakdown.modelsBytes, 1024 ** 3);
  assert.strictEqual(breakdown.vscodeBytes, 2 * 1024 ** 3);
  assert.strictEqual(breakdown.vscodeTotalBytes, 3 * 1024 ** 3);
  // wired includes the model's GPU allocations; move them out of firmware.
  assert.strictEqual(breakdown.firmwareBytes, 1024 ** 3);
  assert.strictEqual(breakdown.otherBytes, 10 * 1024 ** 3 - 4 * 1024 ** 3);
  assert.strictEqual(breakdown.accountedBytes, 4 * 1024 ** 3);
});

test('computeBreakdown clamps negative firmware/other values', () => {
  const system = { totalBytes: 16 * 1024 ** 3, usedBytes: 1024 ** 3, wiredBytes: 512 * 1024 ** 2 };
  const breakdown = memory.computeBreakdown(system, 2 * 1024 ** 3, 4 * 1024 ** 3);
  assert.strictEqual(breakdown.firmwareBytes, 0);
  assert.strictEqual(breakdown.otherBytes, 0);
});

test('readVSCodeRss returns a numeric byte count', () => {
  const result = memory.readVSCodeRss();
  assert.strictEqual(typeof result.bytes, 'number');
  assert.ok(result.bytes >= 0);
  assert.strictEqual(typeof result.processes, 'number');
  assert.ok(result.processes >= 0);
});
