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
import { MemoryRouter } from 'react-router-dom';
import { JSDOM } from 'jsdom';

// Audit Logs: five columns (Date and Time, User, Activity, Status, Action); old/new values stay in View details;
// filters are Search, From/To, Activity and Status. Priority Review is a table with Needs review / Reviewed.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, host, calls, cache, alerts, posts, stubAlerts = true;
const log = { log_id: 9, user_id: 2, actor_label: 'ADM-1', actor_name: 'Cruz, Ana', action: 'account_approved', auditable_type: 'App\\Models\\User', auditable_id: 7,
  old_values: { account_status: 'pending' }, new_values: { account_status: 'active' }, ip_address: '127.0.0.1', user_agent: 'test', created_at: '2026-12-01T02:00:00Z' };
async function api(url, options = {}) {
  calls.push(url);
  if (url.startsWith('/api/admin/audit-alerts')) {
    if (options.method === 'POST') {
      posts.push({ url, body: options.body });
      const a = alerts.find(x => url.includes(x.key));
      if (a.review) { a.review.notes.push({ note: options.body.note, by: 'Ana Cruz', at: '2026-12-01T03:00:00Z' }); return { message: 'Note added.' }; }
      a.review = { reviewed_by: 2, reviewer: 'Ana Cruz', note: options.body.note, reviewed_at: '2026-12-01T03:00:00Z', notes: [] };
      return { message: 'Marked as reviewed.' };
    }
    return { data: alerts.map(a => ({ ...a })), summary: { critical: 0, high: 1, medium: 0 }, note: '' };
  }
  return { data: [log], current_page: 1, last_page: 1, total: 1, summary: { completed: 1, recorded: 0, denied: 0, attention: 0, failed: 0 }, actions: { account_approved: 'Account approved', login: 'Signed in' }, actors: [{ user_id: 2, name: 'Ana Cruz' }] };
}
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/apiClient')) return { apiRequest: api };
    if (name.endsWith('/AuditPriorityAlerts') && stubAlerts) return { __esModule: true, default: () => null };
    if (name.endsWith('/RecordChanges')) return { __esModule: true, default: ({ before, after }) => React.createElement('div', { 'data-testid': 'changes' }, JSON.stringify({ before, after })) };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
const selectByLabel = (text) => [...host.querySelectorAll('label')].find(l => l.textContent.trim() === text)?.parentElement.querySelector('select');
const dialog = () => document.querySelector('[role="dialog"]');
const button = (scope, text) => [...scope.querySelectorAll('button')].find(b => b.textContent.trim() === text);
async function choose(text, value) {
  const node = selectByLabel(text); assert.ok(node, 'Missing ' + text);
  await act(async () => { node.value = value; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await settle();
}
async function render(component) {
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: ['/app/audit'] }, React.createElement(load(component).default, { refreshKey: 0 }))));
  await settle();
}
beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.querySelector('main'); root = createRoot(host); calls = []; posts = []; cache = new Map(); stubAlerts = true;
  alerts = [{ key: 'a'.repeat(64), rule: 'repeated_signin', severity: 'high', title: 'Repeated failed login', detail: '5 unsuccessful attempts.', source: 'login_attempts', record_id: '41', occurred_at: '2026-12-01T02:00:00Z', count: 5, user: 'Marco Santos', review: null }];
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('the table shows Date and Time, User, Activity, Status and Action only', async () => {
  await render('pages/app/AuditLogs');
  assert.deepEqual([...host.querySelectorAll('th')].map(th => th.textContent), ['Date and Time', 'User', 'Activity', 'Status', 'Action']);
  assert.doesNotMatch(host.querySelector('table').textContent, /pending|127\.0\.0\.1|account_approved/, 'No old values, connection details or raw codes in the table');
  assert.match(host.querySelector('tbody').textContent, /Cruz, Ana.*Account approved.*(Completed|Recorded)/);
  const labels = [...host.querySelectorAll('label')].map(l => l.textContent.trim());
  for (const removed of ['Performed by', 'Module', 'Sort']) assert.equal(labels.includes(removed), false, removed + ' filter removed');
  assert.deepEqual(labels, ['Search', 'From', 'To', 'Activity', 'Status']);
});

test('Activity and Status filters reach the server; details keep the values and link to the record history report', async () => {
  await render('pages/app/AuditLogs');
  await choose('Activity', 'account_approved');
  await choose('Status', 'failed');
  const q = new URL(calls.at(-1), 'https://pass.example').searchParams;
  assert.deepEqual([q.get('action'), q.get('outcome')], ['account_approved', 'failed']);
  await act(async () => host.querySelector('button[aria-label="View details of log 9"]').click());
  assert.match(host.querySelector('[data-testid="changes"]').textContent, /"before":\{"account_status":"pending"\}.*"after":\{"account_status":"active"\}/);
  const link = [...document.querySelectorAll('a')].find(a => a.textContent.includes('change history'));
  const target = new URL(link.getAttribute('href'), 'https://pass.example');
  assert.equal(target.pathname, '/app/reports');
  assert.deepEqual([target.searchParams.get('category'), target.searchParams.get('search')], ['history', 'users #7']);
  assert.equal(document.body.innerHTML.includes('/app/records'), false);
});

test('Priority Review lists Activity, User, Date, Status and Action; viewing never reviews; Mark as reviewed needs no note', async () => {
  stubAlerts = false;
  await render('components/AuditPriorityAlerts');
  assert.deepEqual([...host.querySelectorAll('th')].map(th => th.textContent), ['Activity', 'User', 'Date', 'Status', 'Action']);
  assert.match(host.querySelector('tbody').textContent, /Repeated failed login.*Marco Santos.*Needs review/);
  await act(async () => host.querySelector('button[aria-label="View Repeated failed login"]').click()); await settle();
  assert.equal(posts.length, 0, 'Opening an event does not review it');
  assert.match(dialog().textContent, /5 unsuccessful attempts/);
  const mark = button(dialog(), 'Mark as reviewed');
  assert.equal(mark.disabled, false, 'No note is required');
  await act(async () => mark.click()); await settle();
  assert.deepEqual(posts[0].body, { note: '' });
  assert.match(dialog().textContent, /Reviewed by Ana Cruz/);
  assert.equal(button(dialog(), 'Add note').disabled, true, 'Add note needs text');
  await act(async () => button(dialog(), 'Close').click()); await settle();
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent.startsWith('Reviewed')).click());
  assert.match(host.querySelector('tbody').textContent, /Repeated failed login.*Reviewed/);
});
