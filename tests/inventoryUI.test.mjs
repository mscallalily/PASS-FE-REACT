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
import { MemoryRouter } from 'react-router-dom';

// RFID Inventory: four cards (Cards Available, To Hand Over, Issued, Inactive Stickers); each opens its list in a modal.
// The separate "Registered stickers" table was removed; sticker enrollment stays.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
const cache = new Map();
let dom, root, host, calls, copied, fail, handOver;
const tags = ['3D24', '4124', '5D24', '4D24'].map((suffix, i) => ({
  rfid_id: i + 1, tag_uid: 'E2800000000000000000' + suffix, status: i % 2 ? 'available' : 'issued',
  inventory_source: 'reader', inventory_registered_at: '2026-11-17T08:51:00Z', registered_by: 'ADMIN',
  history_count: i % 2 ? 0 : 1, history: [], current: i % 2 ? null : {
    assignment_id: 10 + i, plate_number: 'TEST ' + i, user_name: 'Synthetic Owner', user_code: 'PREVIEW',
    user_type: 'student', assigned_at: '2026-11-17T08:51:00Z', issued_at: '2026-11-17T08:52:00Z',
  },
}));
const waiting = () => [
  { vehicle_id: 7, user_id: 3, user_name: 'Andrea Reyes', user_code: 'STU-1', user_type: 'student', vehicle: 'Honda Click 125', vehicle_type: 'Motorcycle', plate_number: 'ABC 1234', action: 'assign', assignment_id: null, rfid_id: null, tag_uid: null },
  { vehicle_id: 8, user_id: 4, user_name: 'Marco Santos', user_code: 'STU-2', user_type: 'student', vehicle: 'Toyota Vios', vehicle_type: 'Sedan', plate_number: 'XYZ 5678', action: 'assign', assignment_id: null, rfid_id: null, tag_uid: null },
];
const summary = () => ({ total: 4, available: 2, assigned: 0, issued: 2, lost: 0, damaged: 0, revoked: 0, pending_vehicles: handOver.length, to_hand_over: handOver.length });
const meta = total => ({ total, current_page: 1, last_page: 1, per_page: 20 });
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/apiClient')) return { ApiError: class extends Error {}, apiRequest: async (url, options = {}) => {
      calls.push({ url, options });
      if (fail) throw new Error('Inventory unavailable');
      if (url === '/api/rfid/assignment-sessions') return { session_id: 'abc', scan_token: 't', expires_at: new Date(Date.now() + 120000).toISOString() };
      if (url.endsWith('/scan')) { handOver = handOver.filter(r => r.vehicle_id !== JSON.parse(JSON.stringify(options.body)).vehicle_id && r.vehicle_id !== 7); return { message: 'RFID assigned', tag_uid: options.body.tag_uid }; }
      if (url.includes('/history')) return { data: [tags[0].current], meta: meta(1) };
      if (url.startsWith('/api/rfid/inventory/hand-over')) return { data: handOver, meta: meta(handOver.length) };
      const query = new URL(url, 'https://pass.example').searchParams;
      const rows = tags.filter(item => !query.get('status') || item.status === query.get('status'));
      return { data: rows, summary: summary(), pending: [], pending_meta: meta(0), meta: meta(rows.length) };
    } };
    if (name.endsWith('/liveSync')) return { useTopicVersion: () => '0' };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
const dialog = () => document.querySelector('[role="dialog"]');
const click = async (text, scope = host) => {
  const button = [...scope.querySelectorAll('button')].find(node => node.textContent.trim().startsWith(text));
  assert.ok(button, 'Missing button ' + text + ': ' + scope.textContent);
  await act(async () => button.click()); await settle();
};
const openCard = async label => {
  const card = [...host.querySelectorAll('.rfid-summary button')].find(node => node.getAttribute('aria-label') === 'View ' + label);
  assert.ok(card, 'Missing card ' + label); await act(async () => card.click()); await settle();
};
beforeEach(async () => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame', 'KeyboardEvent']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value; } } });
  dom.window.confirm = () => true; globalThis.window.confirm = () => true;
  calls = []; copied = ''; fail = false; handOver = waiting();
  host = document.querySelector('main'); root = createRoot(host);
  await act(async () => root.render(React.createElement(MemoryRouter, {}, React.createElement(load('components/RfidInventoryPanel').default))));
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('four cards are shown and the separate Registered stickers table is gone; enrollment stays', () => {
  const cards = [...host.querySelectorAll('.rfid-summary button')].map(card => card.getAttribute('aria-label'));
  assert.deepEqual(cards, ['View Cards Available', 'View To Hand Over', 'View Issued', 'View Inactive Stickers']);
  assert.match(host.querySelector('.rfid-summary').textContent, /To Hand Over\s*2/i);
  assert.equal(host.textContent.includes('Registered stickers'), false);
  assert.equal(host.querySelector('.rfid-list'), null);
  assert.equal(host.querySelector('table'), null, 'No sticker table on the page');
  assert.ok(host.querySelector('#rfid-inventory-scan'), 'Physical sticker enrollment remains');
});

test('To Hand Over lists user, vehicle and plate, and Assign RFID uses the existing scanning session', async () => {
  await openCard('To Hand Over');
  assert.equal(dialog().getAttribute('aria-label'), 'To hand over');
  assert.ok(calls.some(c => c.url.startsWith('/api/rfid/inventory/hand-over')));
  assert.deepEqual([...dialog().querySelectorAll('th')].map(th => th.textContent), ['User Name', 'Vehicle', 'Plate Number', 'Action']);
  assert.match(dialog().textContent, /Andrea Reyes.*Honda Click 125.*ABC 1234.*Marco Santos/s);

  await click('Assign RFID', dialog());
  assert.equal(dialog().getAttribute('aria-label'), 'Assign RFID');
  const start = calls.find(c => c.url === '/api/rfid/assignment-sessions');
  assert.deepEqual(start.options.body, { vehicle_id: 7 });
  const field = dialog().querySelector('#rfid-assign-scan');
  field.value = 'E28068940000AABBCCDDEEFF';
  await act(async () => field.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await settle();
  const scan = calls.find(c => c.url.endsWith('/scan'));
  assert.equal(scan.options.body.tag_uid, 'E28068940000AABBCCDDEEFF');
  // Back on the refreshed list: the assigned vehicle is gone and the summary was reloaded.
  assert.equal(dialog().getAttribute('aria-label'), 'To hand over');
  assert.match(dialog().textContent, /RFID assigned/);
  assert.doesNotMatch(dialog().querySelector('tbody').textContent, /Andrea Reyes/);
  assert.match(host.querySelector('.rfid-summary').textContent, /To Hand Over\s*1/i);
});

test('Issued list shows the owner and keeps history and retire actions; Cards Available copies the full UID', async () => {
  await openCard('Issued');
  assert.equal(dialog().getAttribute('aria-label'), 'Issued stickers');
  assert.equal(new URL(calls.at(-1).url, 'https://pass.example').searchParams.get('status'), 'issued');
  assert.match(dialog().textContent, /Synthetic Owner/);
  assert.ok([...dialog().querySelectorAll('button')].some(b => b.textContent.includes('Mark lost')));
  await click('View history', dialog());
  assert.equal(dialog().getAttribute('aria-label'), 'Sticker assignment history');
  assert.equal(calls.at(-1).url, '/api/rfid/inventory/1/history');
  await click('Back', dialog()); await click('Close', dialog());

  await openCard('Cards Available');
  assert.equal(new URL(calls.at(-1).url, 'https://pass.example').searchParams.get('status'), 'available');
  await click('Copy UID', dialog());
  assert.equal(copied, tags[1].tag_uid);
  assert.ok(calls.every(call => !call.options.method || call.options.method === 'GET'), 'Viewing never changes inventory');
});

test('a failed list shows an error inside the modal', async () => {
  fail = true;
  await openCard('Cards Available');
  assert.match(dialog().textContent, /Inventory unavailable/);
});
