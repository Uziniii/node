// Flags: --expose-internals
'use strict';

const common = require('../common');
const assert = require('node:assert');
const { internalBinding } = require('internal/test/binding');
const async_wrap = internalBinding('async_wrap');
const {
  async_id_fields,
  constants: { kAsyncIdCounter },
} = async_wrap;
const {
  defaultTriggerAsyncIdScope,
  getDefaultTriggerAsyncId,
  newAsyncId,
  popAsyncContext,
  pushAsyncContext,
} = require('internal/async_hooks');

// Verify newAsyncId() transitions cleanly across 31-bit Smi, int32, and large safe integer boundaries
const savedCounter = async_id_fields[kAsyncIdCounter];
try {
  async_id_fields[kAsyncIdCounter] = 0x3ffffffe;
  assert.strictEqual(newAsyncId(), 0x3fffffff);
  assert.strictEqual(newAsyncId(), 0x40000000);

  async_id_fields[kAsyncIdCounter] = 0x7ffffffe;
  assert.strictEqual(newAsyncId(), 0x7fffffff);
  assert.strictEqual(newAsyncId(), 0x80000000);

  async_id_fields[kAsyncIdCounter] = Number.MAX_SAFE_INTEGER - 1;
  assert.strictEqual(newAsyncId(), Number.MAX_SAFE_INTEGER);
} finally {
  async_id_fields[kAsyncIdCounter] = savedCounter;
}

// Verify getDefaultTriggerAsyncId() via both defaultTriggerAsyncIdScope and kExecutionAsyncId
const boundaryIds = [0, 1, 0x3fffffff, 0x40000000, 0x7fffffff, 0x80000000, Number.MAX_SAFE_INTEGER];
for (const id of boundaryIds) {
  if (id > 0) {
    defaultTriggerAsyncIdScope(id, common.mustCall(() => {
      assert.strictEqual(getDefaultTriggerAsyncId(), id);
    }));
  }

  pushAsyncContext(id, 0, {});
  try {
    assert.strictEqual(getDefaultTriggerAsyncId(), id);
  } finally {
    popAsyncContext(id);
  }
}
