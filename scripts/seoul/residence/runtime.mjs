// Headless geometry QA uses the same TS decoders and material constants as maplab.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  assert.match(path,/^\/seoul-(bld(-dong)?|ground|residence|estate-garden(?:\/[0-9a-f]{12})?)\/([-_0-9]+\.bin|index\.json)(?:\?|$)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};
