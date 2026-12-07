import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {JSDOM} from 'jsdom';
import ts from 'typescript';

test('RFID audit uses an explicit read request and shows the audited counts without changing data', async () => {
 const dom=new JSDOM('<main></main>',{url:'https://pass.example'});
 for(const name of ['window','document','navigator','HTMLElement','Node'])Object.defineProperty(globalThis,name,{configurable:true,value:dom.window[name]});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const calls=[],module={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(new URL('../src/components/RfidAuditPanel.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name=>{
  if(name==='react')return React;
  if(name.endsWith('/AuthContext'))return {useAuth:()=>({user:{id:1,role:'admin'}})};
  if(name.endsWith('/datetime'))return {formatCampusDateTime:()=> 'Dec 3, 2026'};
  if(name.endsWith('/apiClient'))return {apiRequest:async (...args)=>{calls.push(args);return {data:{checked_at:'2026-12-03T10:00:00+08:00',summary:{tag_records:9,inventory_records:5,active_assignments:5,issue_groups:0},issues:[],truncated:false,note:'No records were changed.'}};}};
  throw Error(name);
 },module,module.exports);
 const host=document.querySelector('main'),root=createRoot(host);
 try {
  await act(async()=>root.render(React.createElement(module.exports.default)));
  assert.equal(calls.length,0);
  await act(async()=>host.querySelector('button').click());
  assert.equal(calls.length,1);assert.equal(calls[0][0],'/api/rfid/inventory/audit');assert.equal(calls[0][1].method,undefined);
  assert.match(host.textContent,/No consistency issues detected/);assert.match(host.textContent,/9 tags/);
 } finally {await act(async()=>root.unmount());dom.window.close();}
});
