// Each job lives in a short-lived worker. Only JSON strings cross the guest boundary.
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import release from '@jitl/quickjs-wasmfile-release-sync';

const engine = await newQuickJSWASMModuleFromVariant(release);
const { code, inputs } = workerData;

function evaluate(input) {
  // A fresh runtime for every example. No host functions or module loader.
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(12 * 1024 * 1024);
  runtime.setMaxStackSize(256 * 1024);
  const deadline = performance.now() + 180;
  runtime.setInterruptHandler(() => performance.now() >= deadline);
  const ctx = runtime.newContext();
  try {
    const source = `"use strict";
      (function () {
        const input = JSON.parse(${JSON.stringify(JSON.stringify(input))});
        const value = (function(input) {
          ${code}
        })(input);
        let count = 0;
        return JSON.stringify(value, function(key, item) {
          if (++count > 8000) throw Error('Too many values');
          if (typeof item === 'number' && !Number.isFinite(item)) throw Error('Non-finite result');
          if (['undefined','function','bigint','symbol'].includes(typeof item) ||
              (item !== null && typeof item === 'object' && !Array.isArray(item) &&
               Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null))
            throw Error('Return synchronous plain JSON');
          return item;
        });
      })()`;
    const result = ctx.evalCode(source, 'custom.js', {type:'global'});
    if (result.error) {
      const err = result.error.consume(e => ctx.dump(e));
      return {error:String(err?.message ?? err ?? 'QuickJS error').slice(0,350)};
    }
    const json = result.value.consume(v => ctx.typeof(v)==='string' ? ctx.getString(v) : '');
    if (!json || Buffer.byteLength(json)>16*1024) return {error:'Return at most 16 KiB of JSON.'};
    return {value:JSON.parse(json)};
  } finally {
    ctx.dispose();
    runtime.dispose();
  }
}
const results=[];
for (const input of inputs) {
  const result = evaluate(input);
  results.push(result);
  if (result.error) break;
}
parentPort.postMessage(results);
