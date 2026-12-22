'use strict';

const common = require('../common');
const assert = require('node:assert');

// Preserve process.nextTick function metadata
assert.strictEqual(process.nextTick.name, 'nextTick');
assert.strictEqual(process.nextTick.length, 1);
assert.deepStrictEqual(Object.getOwnPropertyDescriptor(process.nextTick, 'length'), {
  value: 1,
  writable: false,
  enumerable: false,
  configurable: true,
});

// Exact argument forwarding and arguments.length for 0..6 args and explicit undefined
const cases = [
  [],
  [undefined],
  [1],
  [1, undefined],
  [1, 2],
  [1, 2, 3],
  [1, 2, 3, undefined],
  [1, 2, 3, 4],
  [1, 2, 3, 4, 5],
  [1, 2, 3, 4, 5, 6],
];

for (const expected of cases) {
  process.nextTick(common.mustCall(function(...received) {
    assert.strictEqual(this, undefined);
    assert.strictEqual(arguments.length, expected.length);
    assert.deepStrictEqual(received, expected);
  }), ...expected);
}

// Sloppy-mode `this` binding for 5+ args (ReflectApply path)
const sloppyCheck = new Function(
  'assert',
  'return function(a, b, c, d, e) { assert.strictEqual(this, globalThis); };',
)(assert);
process.nextTick(common.mustCall(sloppyCheck), 1, 2, 3, 4, 5);
