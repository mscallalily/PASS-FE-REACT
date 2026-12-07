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

// Phase 2: one Settings entry (Profile, Account Security, System Settings, Data Backup and Recovery).
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, host, calls, cache;
const backup = { id: 'pass-backup-20261205-010203-a1b2c3d4', created_at: '2026-12-05T01:02:03Z', created_by: 'ADM-1', database: 'projectsystem', database_identifier: 'abc123', schema_version: '2026_12_06_000001_refresh_stale_history_triggers',
  tables: 54, history_triggers: 95, record_history_rows: 10, audit_log_rows: 5, includes: {}, size: 2048000, sha256: 'f'.repeat(64), status: 'created', origin: 'created', verified_at: null };
async function api(url, options = {}) {
  calls.push({ url, method: options.method ?? 'GET', body: options.body });
  if (url === '/api/profile') return { data: { name: 'Ana Cruz', first_name: 'Ana', middle_name: null, last_name: 'Cruz', suffix: null, email: 'admin@dyci.edu.ph', id_number: 'ADM-1', department: null, contact_number: '09170000000', account_status: 'active' } };
  if (url === '/api/admin/system-settings') return { data: { system_name: 'PASS', institution_name: 'DYCI', contact_email: 'a@b.c', contact_phone: '' } };
  if (url === '/api/admin/backups' && options.method === 'POST') return { message: 'Backup created.', data: backup };
  if (url === '/api/admin/backups') return { data: [backup], restore: { in_browser: false, reason: 'Restoring replaces every PASS record, so it is not run from the browser.', command: 'php artisan pass:backup:restore <backup-id> <new_database_name>', guide: 'docs/backup-and-recovery.md' }, max_upload_mb: 512 };
  if (url.endsWith('/verify')) return { ok: true, checks: [{ key: 'signature', label: 'Manifest is signed by this PASS installation', ok: true }], backup: { ...backup, status: 'verified' } };
  if (url === '/api/admin/backups/trigger-check') return { ok: true, issues: [], tables: 31, triggers: 95, guards: { update: { exists: true, rejects: true }, delete: { exists: true, rejects: true } }, history: { total: 10, last_at: null } };
  throw new Error('Unexpected request ' + url);
}
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/apiClient')) return { apiRequest: api, apiBlob: async () => new Blob(['x']), ApiError: class extends Error {} };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ logout: async () => {}, user: { role: 'admin' } }) };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
const tab = (text) => [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === text);
const button = (text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text);
async function render(url) {
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [url] }, React.createElement(load('pages/app/Settings').default))));
  await settle();
}
beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame', 'FormData', 'File']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.querySelector('main'); root = createRoot(host); calls = []; cache = new Map();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('Settings combines Profile, Account Security, System Settings and Data Backup and Recovery', async () => {
  await render('/app/settings');
  assert.deepEqual([...host.querySelectorAll('[role="tab"]')].map(t => t.textContent), ['Profile', 'Account Security', 'System Settings', 'Data Backup and Recovery']);
  assert.equal(tab('Profile').getAttribute('aria-selected'), 'true');
  assert.equal(tab('Profile').tabIndex, 0);
  assert.equal(tab('System Settings').tabIndex, -1);
  assert.equal(host.querySelector('[role="tabpanel"]').getAttribute('aria-labelledby'), tab('Profile').id);
  assert.match(host.textContent, /Account Information/);
  assert.doesNotMatch(host.textContent, /Change Password/);

  await act(async () => tab('Account Security').click()); await settle();
  assert.match(host.textContent, /Change Password/);
  assert.doesNotMatch(host.textContent, /Account Information/);
  assert.equal(host.querySelectorAll('input[type="password"]').length, 3, 'Current, new and confirmation passwords are still required');
  assert.equal(host.querySelector('input[autocomplete="new-password"]').minLength, 8);

  await act(async () => tab('System Settings').click()); await settle();
  assert.match(host.textContent, /General Information/);
  assert.equal(host.querySelectorAll('h1').length, 1, 'Embedded sections do not repeat the page title');
});

test('backup section lists metadata, creates, verifies, checks triggers and explains restore without a browser restore', async () => {
  await render('/app/settings?section=backup');
  assert.ok(calls.some(c => c.url === '/api/admin/backups' && c.method === 'GET'));
  assert.deepEqual([...host.querySelectorAll('tbody tr:first-child td')].map(cell => cell.dataset.label), ['Created', 'Schema version', 'Database', 'Size', 'Checksum', 'Status', 'Actions']);
  assert.ok([...host.querySelectorAll('tbody td')].every(cell => cell.querySelector('.pass-cell-value')), 'Mobile cells keep their values grouped beside the field label');
  for (const text of ['2026_12_06_000001_refresh_stale_history_triggers', 'projectsystem', '2.0 MB', 'ffffffffffff', 'MOCK-SIS database (not included)', 'Uploaded documents (not included)', 'Report exports are not backups']) assert.ok(host.textContent.includes(text), 'Missing ' + text);
  assert.match(host.textContent, /php artisan pass:backup:restore/);
  assert.equal(button('Restore'), undefined, 'No browser restore action');

  await act(async () => button('Create backup').click()); await settle();
  assert.ok(calls.some(c => c.url === '/api/admin/backups' && c.method === 'POST'));
  assert.match(host.textContent, /Backup created\. pass-backup-20261205-010203-a1b2c3d4/);

  await act(async () => button('Verify pass-backup-20261205-010203-a1b2c3d4').click()); await settle();
  assert.match(document.body.textContent, /Backup verified/);
  assert.match(document.body.textContent, /Manifest is signed by this PASS installation/);

  await act(async () => button('Verify history triggers').click()); await settle();
  assert.match(host.textContent, /All history triggers are current and the append-only guards work/);
  assert.match(host.textContent, /update rejected · delete rejected/);
});

test('import refuses a file that is not a PASS backup before uploading it', async () => {
  await render('/app/settings?section=backup');
  const input = host.querySelector('input[aria-label="Backup file"]');
  const file = new dom.window.File(['DROP DATABASE x;'], 'evil.sql', { type: 'application/sql' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))); await settle();
  assert.match(host.querySelector('[role="alert"]').textContent, /Choose a PASS backup file \(\.sql\.gz\)/);
  assert.equal(calls.some(c => c.url === '/api/admin/backups/import'), false);
});
