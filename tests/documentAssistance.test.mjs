import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import ts from 'typescript';

test('document assistance compares current claims and never applies or approves a suggestion automatically', async () => {
  const dom = new JSDOM('<main></main>', {url: 'https://pass.example'});
  for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node']) Object.defineProperty(globalThis, name, {configurable: true, value: dom.window[name]});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const source = fs.readFileSync(new URL('../src/components/DocumentAssistancePanel.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true}}).outputText;
  const module = {exports: {}};
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {assert.equal(name,'react'); return React;}, module, module.exports);
  const calls = [], host = document.querySelector('main'), root = createRoot(host);
  const report = {version:'ocr-assistance-v1',advisory_only:true,documents:[{kind:'or',label:'OR',reading_status:'read',issues:[],comparisons:[{field:'registration_valid_until',label:'Registration valid until',read:'2030-12-31',submitted:null,status:'suggested'}]}]};
  try {
    await act(async () => root.render(React.createElement(module.exports.default, {report,claims:{or:{registration_valid_until:'2031-12-31'}},onUse:(...args) => calls.push(args)})));
    assert.equal(calls.length,0);
    assert.match(host.textContent,/Compare with original/);
    assert.match(host.textContent,/2031-12-31/);
    assert.match(host.textContent,/does not verify authenticity or grant approval/);
    await act(async () => host.querySelector('button').click());
    assert.deepEqual(calls,[['registration_valid_until','2030-12-31','or']]);
    report.documents[0].comparisons[0].read = null;
    await act(async () => root.render(React.createElement(module.exports.default, {report,onUse:()=>assert.fail('Invented suggestion')})));
    assert.equal(host.querySelector('button'),null);
  } finally {
    await act(async () => root.unmount()); dom.window.close();
  }
});
