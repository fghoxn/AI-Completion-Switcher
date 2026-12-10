'use strict';

const test = require('node:test');
const assert = require('assert');
const os = require('os');
const path = require('path');

const util = require('../src/util');

test('expandHome expands ~ and ${home}', () => {
  const home = os.homedir();
  assert.strictEqual(util.expandHome('~/models'), path.join(home, 'models'));
  assert.strictEqual(util.expandHome('${home}/models'), path.join(home, 'models'));
  assert.strictEqual(util.expandHome('/tmp/abs'), '/tmp/abs');
  assert.strictEqual(util.expandHome(''), '');
});

test('formatBytes is human readable', () => {
  assert.strictEqual(util.formatBytes(0), '0 B');
  assert.strictEqual(util.formatBytes(1024), '1.0 KB');
  assert.ok(util.formatBytes(1024 ** 3).endsWith('GB'));
});

test('fillTemplate replaces all placeholders', () => {
  const rendered = util.fillTemplate('run ${python} -m mlx_lm server --port ${port}', {
    python: '/usr/bin/python3',
    port: 1235,
  });
  assert.strictEqual(rendered, 'run /usr/bin/python3 -m mlx_lm server --port 1235');
});

test('never-expanding template leaves unknown placeholders intact', () => {
  const rendered = util.fillTemplate('${a}-${b}', { a: '1' });
  assert.strictEqual(rendered, '1-${b}');
});
