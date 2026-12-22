'use strict';

const {
  Array,
  FunctionPrototypeBind,
  ObjectDefineProperty,
  ReflectApply,
  Symbol,
} = primordials;

const {
  constants: { kExiting },
  privateSymbols: { exit_info_private_symbol },
} = internalBinding('util');

const {
  // For easy access to the nextTick state in the C++ land,
  // and to avoid unnecessary calls into JS land.
  tickInfo,
  // Used to run V8's micro task queue.
  runMicrotasks,
  setTickCallback,
  enqueueMicrotask,
} = internalBinding('task_queue');

const {
  setHasRejectionToWarn,
  hasRejectionToWarn,
  listenForRejections,
  processPromiseRejections,
} = require('internal/process/promises');

const {
  getDefaultTriggerAsyncId,
  enabledHooksExist,
  newAsyncId,
  initHooksExist,
  emitInit,
  emitBefore,
  emitAfter,
  emitDestroy,
  symbols: { async_id_symbol, trigger_async_id_symbol },
} = require('internal/async_hooks');
const FixedQueue = require('internal/fixed_queue');

const {
  validateFunction,
} = require('internal/validators');

const { AsyncResource } = require('async_hooks');

const AsyncContextFrame = require('internal/async_context_frame');

const async_context_frame = Symbol('kAsyncContextFrame');

// *Must* match Environment::TickInfo::Fields in src/env.h.
const kHasTickScheduled = 0;

function hasTickScheduled() {
  return tickInfo[kHasTickScheduled] === 1;
}

function setHasTickScheduled(value) {
  tickInfo[kHasTickScheduled] = value ? 1 : 0;
}

const queue = new FixedQueue();
const exitInfo = process[exit_info_private_symbol];

// Should be in sync with RunNextTicksNative in node_task_queue.cc
function runNextTicks() {
  if (!hasTickScheduled() && !hasRejectionToWarn())
    runMicrotasks();
  if (!hasTickScheduled() && !hasRejectionToWarn())
    return;

  processTicksAndRejections();
}

function processTicksAndRejections() {
  let tock;
  do {
    while ((tock = queue.shift()) !== null) {
      const priorContextFrame =
        AsyncContextFrame.exchange(tock[async_context_frame]);

      const asyncId = tock[async_id_symbol];
      emitBefore(asyncId, tock[trigger_async_id_symbol], tock);

      try {
        const callback = tock.callback;
        switch (tock.argc) {
          case 0: callback(); break;
          case 1: callback(tock.arg1); break;
          case 2: callback(tock.arg1, tock.arg2); break;
          case 3: callback(tock.arg1, tock.arg2, tock.arg3); break;
          case 4: {
            const args = tock.arg1;
            callback(args[0], args[1], args[2], args[3]);
            break;
          }
          default: ReflectApply(callback, undefined, tock.arg1);
        }
      } finally {
        emitDestroy(asyncId);
      }

      emitAfter(asyncId);

      AsyncContextFrame.set(priorContextFrame);
    }
    runMicrotasks();
  } while (!queue.isEmpty() ||
           (hasRejectionToWarn() && processPromiseRejections()));
  setHasTickScheduled(false);
  setHasRejectionToWarn(false);
}

// `nextTick()` will not enqueue any callback when the process is about to
// exit since the callback would not have a chance to be executed.
// The async resource behind each `process.nextTick()` call. A class keeps
// every instance on one map with all fields in-object; an object literal
// with computed symbol keys spills them into a separate property array.
class TickObject {
  constructor(callback, argc, arg1, arg2, arg3, asyncId, triggerAsyncId) {
    this[async_id_symbol] = asyncId;
    this[trigger_async_id_symbol] = triggerAsyncId;
    this[async_context_frame] = AsyncContextFrame.current();
    this.callback = callback;
    this.argc = argc;
    this.arg1 = arg1;
    this.arg2 = arg2;
    this.arg3 = arg3;
  }
}

function nextTick(callback, a1, a2, a3) {
  validateFunction(callback, 'callback');

  if (exitInfo[kExiting] === 1)
    return;

  const argc = arguments.length - 1;
  let arg1 = a1;
  let arg2 = a2;
  let arg3 = a3;
  if (argc > 3) {
    arg1 = new Array(argc);
    arg1[0] = a1;
    arg1[1] = a2;
    arg1[2] = a3;
    for (let i = 3; i < argc; i++)
      arg1[i] = arguments[i + 1];
    arg2 = undefined;
    arg3 = undefined;
  }

  if (queue.isEmpty())
    setHasTickScheduled(true);
  const asyncId = newAsyncId();
  const triggerAsyncId = getDefaultTriggerAsyncId();
  const tickObject = new TickObject(
    callback, argc, arg1, arg2, arg3, asyncId, triggerAsyncId,
  );
  if (initHooksExist())
    emitInit(asyncId, 'TickObject', triggerAsyncId, tickObject);
  queue.push(tickObject);
}

ObjectDefineProperty(nextTick, 'length', {
  __proto__: null,
  value: 1,
  configurable: true,
});

function runMicrotask() {
  this.runInAsyncScope(() => {
    const callback = this.callback;
    try {
      callback();
    } finally {
      this.emitDestroy();
    }
  });
}

const defaultMicrotaskResourceOpts = { requireManualDestroy: true };

function queueMicrotask(callback) {
  validateFunction(callback, 'callback');

  if (enabledHooksExist()) {
    const asyncResource = new AsyncResource(
      'Microtask',
      defaultMicrotaskResourceOpts,
    );
    asyncResource.callback = callback;
    enqueueMicrotask(FunctionPrototypeBind(runMicrotask, asyncResource));
  } else {
    // Fast path: V8's CallableTask preserves ContinuationPreservedEmbedderData.
    enqueueMicrotask(callback);
  }
}

module.exports = {
  setupTaskQueue() {
    // Sets the per-isolate promise rejection callback
    listenForRejections();
    // Sets the callback to be run in every tick.
    setTickCallback(processTicksAndRejections);
    return {
      nextTick,
      runNextTicks,
    };
  },
  queueMicrotask,
};
