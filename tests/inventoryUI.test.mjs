import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
const cache = new Map();
let dom, root, host, calls, copied, fail;
const tags = ['3D24', '4124', '5D24', '4D24'].map((suffix, i) => ({
  rfid_id: i + 1, tag_uid: 'E2800000000000000000' + suffix, status: i % 2 ? 'available' : 'issued',
  inventory_source: 'reader', inventory_registered_at: '2026-11-17T08:51:00Z', registered_by: 'ADMIN',
  history_count: i % 2 ? 0 : 1, history: [], current: i % 2 ? null : {
    assignment_id: 10 + i, plate_number: 'TEST ' + i, user_name: 'Synthetic Owner', user_code: 'PREVIEW',
    user_type: 'student', assigned_at: '2026-11-17T08:51:00Z', issued_at: '2026-11-17T08:52:00Z',
  },
}));
const summary = { total: 4, available: 2, assigned: 0, issued: 2, lost: 0, damaged: 0, revoked: 0, pending_vehicles: 0 };
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ user: { id: 1, role: 'admin' } }) };
    if (name.endsWith('/apiClient')) return { apiRequest: async (url, options = {}) => {
      calls.push({ url, options });
      if (fail) throw new Error('Inventory unavailable');
      if (url.includes('/history')) return { data: [tags[0].current], meta: { total: 1, current_page: 1, last_page: 1, per_page: 20 } };
      const query = new URL(url, 'https://pass.example').searchParams;
      const rows = tags.filter(item => !query.get('status') || item.status === query.get('status'));
      const page = Number(query.get('page') || 1);
      return { data: rows.slice(page - 1, page), summary, pending: [], pending_meta: { total: 0, current_page: 1, last_page: 1, per_page: 20 }, meta: { total: rows.length, current_page: page, last_page: rows.length, per_page: 1 } };
    } };
    if (name.endsWith('/liveSync')) return { useTopicVersion: () => '0' };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
const click = async text => {
  const button = [...host.querySelectorAll('button')].find(node => node.textContent.trim().startsWith(text));
  assert.ok(button, 'Missing button ' + text + ': ' + host.textContent);
  await act(async () => button.click());
};
beforeEach(async () => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value; } } });
  calls = []; copied = ''; fail = false;
  host = document.querySelector('main'); root = createRoot(host);
  await act(async () => root.render(React.createElement(load('components/RfidInventoryPanel').default)));
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('status filters request server-wide results and reset pagination while retaining summary counts', async () => {
  await click('Next'); await settle();
  assert.equal(new URL(calls.at(-1).url, 'https://pass.example').searchParams.get('page'), '2');
  await click('Available');
  assert.match(host.querySelector('.rfid-total').textContent, /4 registered/);
  await settle();
  const query = new URL(calls.at(-1).url, 'https://pass.example').searchParams;
  assert.equal(query.get('status'), 'available');
  assert.equal(query.get('page') || '1', '1');
  assert.equal(host.querySelectorAll('.rfid-list tbody tr').length, 1);
  assert.equal(host.querySelector('.rfid-uid strong').textContent, '4124');
});
test('Copy UID writes the entire original identifier without display grouping', async () => {
  await click('Copy UID');
  assert.equal(copied, tags[0].tag_uid);
  assert.match(host.querySelector('.rfid-copy').textContent, /Copied/);
  assert.equal(host.querySelector('.rfid-uid strong').textContent, '3D24');
  await click('Next'); await settle();
  assert.match(host.querySelector('.rfid-copy').textContent, /Copy UID/);
});
test('history opens separately and reads only the selected sticker history', async () => {
  await click('View history');
  assert.equal(host.querySelector('[role="dialog"]').getAttribute('aria-label'), 'Sticker assignment history');
  assert.equal(calls.at(-1).url, '/api/rfid/inventory/1/history');
  assert.equal(host.querySelectorAll('.rfid-list tbody tr').length, 1);
  assert.ok(calls.every(call => !call.options.method || call.options.method === 'GET'));
});
test('a failed filter request hides stale rows and offers a retry', async () => {
  fail = true; await click('Available'); await settle();
  assert.equal(host.querySelector('.rfid-list table'), null);
  assert.match(host.querySelector('[role="alert"]').textContent, /Inventory unavailable/);
  assert.ok([...host.querySelectorAll('button')].some(button => button.textContent === 'Retry inventory'));
});
