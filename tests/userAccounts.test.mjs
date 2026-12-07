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

const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, host, calls, archived, waiting, cache;
const details = {
  id: '7',
  institution: { full_name: 'Reyes, Andrea', email: 'reyes.andrea.college@dyci.edu.ph', user_type: 'student', category: 'College students', id_number: '2026-0007', lrn: null, department: 'Engineering', program_or_position: 'BSCE', year_level: '2', strand: null, institution_status: 'enrolled', account_status: 'active', archived_at: null, role: 'student' },
  license: { license_id: 3, license_number: 'N01-23-456789', expiry_date: '2030-04-18', expired: false, status: 'verified', license_status: 'valid', has_file: true },
  vehicles: [
    { vehicle_id: 11, plate_number: 'ABC 1234', make: 'Toyota', model: 'Vios', year_model: 2022, vehicle_type: 'Car', color: 'White', identifiers: { 'OR number': 'OR-1' }, registration_status: 'approved', authorization: { authorization_id: 21, status: 'approved', valid_from: '2026-01-01', valid_until: '2027-01-01', expired: false, remarks: null }, documents: { or: true, cr: true }, rfid: { state: 'active', tag_uid: 'E200AA', assigned_at: null }, parked_now: true },
    { vehicle_id: 12, plate_number: 'XYZ 9876', make: 'Honda', model: 'Click', year_model: 2021, vehicle_type: 'Motorcycle', color: 'Red', identifiers: {}, registration_status: 'approved', authorization: { authorization_id: 22, status: 'suspended', valid_from: '2026-01-01', valid_until: '2027-01-01', expired: false, remarks: 'Expired OR' }, documents: { or: false, cr: false }, rfid: { state: 'suspended', tag_uid: 'E200BB', assigned_at: null }, parked_now: false },
  ],
};
const row = () => ({ id: '7', name: 'Reyes, Andrea', email: 'reyes.andrea.college@dyci.edu.ph', idNum: '2026-0007', role: 'student', userType: 'student', status: 'active', registered: '2026-11-01T00:00:00Z', archivedAt: archived ? '2026-12-01T00:00:00Z' : null });

async function api(url, options = {}) {
  calls.push({ url, options });
  if (url.startsWith('/api/registration/applications')) return { data: waiting ? [{ id: 1 }] : [], last_page: 1 };
  if (url.startsWith('/api/admin/users?')) return { users: { data: [row()], current_page: 1, last_page: 1, total: 1 } };
  if (url === '/api/admin/users/7/details') return { data: { ...details, institution: { ...details.institution, archived_at: archived ? '2026-12-01T00:00:00Z' : null } } };
  if (url.includes('/record-archives/users/7/')) { archived = url.endsWith('/archive'); return { message: archived ? 'Account archived.' : 'Account restored.' }; }
  if (url.includes('/vehicles/authorizations/')) return { message: 'Vehicle access suspended.' };
  if (url.includes('/record-archives/vehicles/')) return { message: 'Record archived.' };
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
    if (name.endsWith('/apiClient')) return { apiRequest: (url, options = {}) => api(url, { ...options, body: options.body }), apiBlob: async () => new Blob(['x'], { type: 'image/jpeg' }), getToken: () => 't' };
    if (name.endsWith('/http')) return { jsonFetch: async (url, options = {}) => { try { const data = await api(url, { ...options, body: options.body ? JSON.parse(options.body) : undefined }); return { ok: true, status: 200, json: async () => data }; } catch (e) { return { ok: false, status: 500, json: async () => ({ message: e.message }) }; } } };
    if (name.endsWith('/RegistrationWorkspace')) return { __esModule: true, default: () => React.createElement('section', { 'data-testid': 'review-queue' }, 'Consolidated registration review') };
    if (name.endsWith('/PrivilegedAccountInvitations')) return { PrivilegedAccountInviteModal: ({ open }) => open ? React.createElement('div', { role: 'dialog' }, 'Invite form') : null, PrivilegedInvitationStatus: () => null };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
const button = (text, scope = host) => [...scope.querySelectorAll('button')].find(node => node.textContent.trim() === text);
const click = async (text, scope) => { const b = button(text, scope); assert.ok(b, 'Missing ' + text); await act(async () => b.click()); };
async function render(url = '/app/users') {
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [url] }, React.createElement(load('pages/app/UserManagement').default))));
  await settle();
}
beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.localStorage = dom.window.localStorage; globalThis.sessionStorage = dom.window.sessionStorage; localStorage.setItem('pass_auth_token', 't');
  URL.createObjectURL = () => 'blob:preview'; URL.revokeObjectURL = () => {};
  globalThis.confirm = dom.window.confirm = () => true;
  host = document.querySelector('main'); root = createRoot(host); calls = []; archived = false; waiting = false; cache = new Map();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('All Users lists every status by default, with Invite beside the list heading and no pending-approval tab', async () => {
  await render();
  const list = calls.find(call => call.url.startsWith('/api/admin/users?')).url;
  assert.equal(new URL(list, 'https://pass.example').searchParams.get('archive'), 'all');
  assert.equal(host.querySelector('[data-testid="review-queue"]'), null, 'The review queue is hidden while no application is waiting');
  assert.doesNotMatch(host.textContent, /Pending Approval|Manage user accounts and registration requests/);
  const heading = [...host.querySelectorAll('h2')].find(node => node.textContent === 'Users');
  assert.ok(button('Invite Admin / Staff', heading.parentElement.parentElement), 'Invite sits beside the All Users list heading');
  assert.deepEqual([...host.querySelector('select[aria-label="Status"]').options].map(o => o.textContent), ['All', 'Active', 'Archived', 'Pending', 'Suspended', 'Deactivated']);
});

test('the consolidated review queue appears only while applications wait, and ?category= filters the list', async () => {
  waiting = true;
  await render('/app/users?category=college&status=pending');
  assert.ok(host.querySelector('[data-testid="review-queue"]'));
  const query = new URL(calls.find(call => call.url.startsWith('/api/admin/users?')).url, 'https://pass.example').searchParams;
  assert.equal(query.get('category'), 'college');
  assert.equal(query.get('status'), 'pending');
  assert.match(host.textContent, /College students/);
});

test('user details group documents and RFID per vehicle and offer suspend / lift actions', async () => {
  await render();
  await click('Reyes, Andrea'); await settle();
  const dialog = host.querySelector('[role="dialog"]');
  assert.ok(calls.some(call => call.url === '/api/admin/users/7/details'));
  for (const text of ['Institutional details', 'College students', "Driver's license", 'N01-23-456789', 'ABC 1234 · Toyota Vios', 'XYZ 9876 · Honda Click', 'Currently Parked', 'Expired OR', 'E200AA']) assert.match(dialog.textContent, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.ok(button('View OR', dialog) && button('View CR', dialog), 'The vehicle with documents offers OR and CR previews');
  assert.equal([...dialog.querySelectorAll('button')].filter(b => b.textContent === 'View OR').length, 1, 'Documents are not shown for the vehicle without files');
  assert.ok(button('Lift suspension', dialog));
  await click('Suspend access', dialog);
  const confirm = button('Suspend', dialog);
  assert.equal(confirm.disabled, true, 'A reason is required');
  const reason = dialog.querySelector('textarea');
  await act(async () => { reason.value = 'Expired registration'; reason[Object.keys(reason).find(k => k.startsWith('__reactProps'))].onChange({ target: reason }); });
  await click('Suspend', dialog); await settle();
  const patch = calls.find(call => call.url === '/api/vehicles/authorizations/21/suspend');
  assert.deepEqual([patch.options.method, patch.options.body], ['PATCH', { reason: 'Expired registration' }]);
});

test('Archive asks for a reason, refreshes, and the same row then offers Restore', async () => {
  await render();
  await click('Archive');
  const reason = host.querySelector('#archive-reason');
  await act(async () => { reason.value = 'Graduated this term.'; reason[Object.keys(reason).find(k => k.startsWith('__reactProps'))].onChange({ target: reason }); });
  await click('Archive account'); await settle();
  assert.ok(calls.some(call => call.url === '/api/admin/record-archives/users/7/archive' && call.options.method === 'POST'));
  assert.ok(button('Restore'), 'The archived row stays listed under All with a Restore action');
  assert.match(host.textContent, /archived/);
});

test('each vehicle in user details can be archived with a reason through the record-archive workflow', async () => {
  await render();
  await click('Reyes, Andrea'); await settle();
  const dialog = host.querySelector('[role="dialog"]');
  assert.equal([...dialog.querySelectorAll('button')].filter(b => b.textContent === 'Archive vehicle').length, 2, 'One archive action per vehicle');
  await click('Archive vehicle', dialog);
  assert.match(dialog.textContent, /history are kept/);
  assert.equal(button('Archive', dialog).disabled, true, 'A reason is required');
  const reason = dialog.querySelector('textarea');
  await act(async () => { reason.value = 'Vehicle sold by the owner.'; reason[Object.keys(reason).find(k => k.startsWith('__reactProps'))].onChange({ target: reason }); });
  await click('Archive', dialog); await settle();
  const post = calls.find(call => call.url === '/api/admin/record-archives/vehicles/11/archive');
  assert.deepEqual([post.options.method, post.options.body], ['POST', { reason: 'Vehicle sold by the owner.' }]);
});
