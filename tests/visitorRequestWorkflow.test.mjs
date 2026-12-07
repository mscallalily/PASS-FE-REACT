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

// Visitor Request dropdown workflow (saved personal license, saved drivers, saved vehicles) and the Visitor Profile.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, cache, responses, calls;
class ApiError extends Error { constructor(message, fieldErrors = {}) { super(message); this.fieldErrors = fieldErrors; } }
const stubs = {
  '/lib/apiClient': () => ({
    ApiError,
    apiRequest: async (url, options = {}) => { calls.push({ url, options }); const r = responses[url]; if (r instanceof Error) throw r; return typeof r === 'function' ? r(options) : r ?? {}; },
    apiBlob: async () => new Blob(['x']),
  }),
  '/context/AuthContext': () => ({ useAuth: () => ({ user: null, logout: async () => {}, refreshUser: async () => {} }) }),
  '/lib/liveSync': () => ({ useTopicVersion: () => 0 }),
  '/components/Layout': () => ({ default: ({ children }) => children }),
  '/components/ParkingAvailabilityMap': () => ({ default: () => null }),
  '/components/VisitorDocuments': () => ({ default: () => null }),
  '/components/QrCode': () => ({ default: () => null }),
  '/components/Brand': () => ({ DyciLogo: () => null, BrandLockup: () => null }),
};
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  cache.set(resolved, module.exports);
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    const stub = Object.keys(stubs).find(key => name.endsWith(key));
    if (stub) return stubs[stub]();
    if (name === 'react-router-dom') return { Link: ({ children }) => React.createElement('a', null, children), useNavigate: () => () => {}, useParams: () => ({}) };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const click = async node => { await act(async () => node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))); await settle(); };
async function choose(id, value) {
  const select = document.getElementById(id);
  assert.ok(select, `select #${id}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set.call(select, value);
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  await settle();
}
const options = id => [...document.getElementById(id).options].map(option => option.textContent);
const text = () => document.body.textContent;
const today = new Date().toISOString().slice(0, 10);
const license = (source, name, expiry = '2035-12-31', problem = null) => ({ source, name, license_reference: '**** 6789', expiry_date: expiry, problem });
const car = { vehicle_id: 7, source: 3, plate_number: 'NBC 1234', make: 'TOYOTA', model: 'VIOS', vehicle_type: 'Sedan', type_available: true, registration_valid_until: '2035-12-31', missing: { or: false, cr: false } };

beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'FormData', 'File', 'Blob', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.URL.createObjectURL = () => 'blob:saved'; globalThis.URL.revokeObjectURL = () => {};
  root = createRoot(document.querySelector('main')); cache = new Map(); calls = [];
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

async function renderForm(saved) {
  responses = { '/api/guest/saved-documents': saved, '/api/guest/requests': { message: 'Submitted. Awaiting Parking Staff approval.' } };
  const { RequestForm } = load('pages/GuestDashboardPage');
  await act(async () => root.render(React.createElement(RequestForm, { onSubmitted: () => {} })));
  await settle();
}

test('I will drive uses the current personal license automatically and offers only the vehicle dropdown', async () => {
  await renderForm({ personal_license: license(1, 'ANA MARIA CRUZ'), drivers: [license(2, 'JUAN REYES')], vehicles: [car] });
  assert.deepEqual(options('driver-choice'), ['I will drive', 'Another person will drive']);
  assert.equal(document.getElementById('driver-license-source'), null, 'No saved/upload license choice when self-driving');
  assert.equal(document.querySelector('[aria-label="Upload Your Driver\'s License"]'), null, 'No license upload when the saved one is valid');
  assert.match(text(), /ANA MARIA CRUZ/);
  assert.ok([...document.querySelectorAll('button')].some(b => b.textContent.includes("View Driver's License")), 'Clickable license preview');
  assert.deepEqual(options('vehicle-source'), ['Use Saved Vehicle', 'Upload New Vehicle']);
  assert.equal(document.getElementById('vehicle-source').value, 'saved');
  assert.deepEqual(options('saved-vehicle'), ['Select a vehicle', 'TOYOTA · VIOS · NBC 1234']);
  assert.equal(document.querySelector('[aria-label="Upload Official Receipt (OR)"]'), null, 'A valid saved vehicle needs no OR/CR upload');
  for (const label of ['Who will drive?', 'Vehicle Documents', 'Purpose of Visit', 'Visit Date (Manila time)']) {
    const span = [...document.querySelectorAll('.guest-field > span')].find(node => node.textContent.startsWith(label));
    assert.ok(span?.textContent.endsWith('*'), `${label} is marked required`);
  }

  // Replace License shows the upload; the saved vehicle stays selected.
  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Replace License'));
  assert.ok(document.querySelector('[aria-label="Upload Your Driver\'s License"]'));
  assert.equal(document.getElementById('saved-vehicle').value, '7');

  // Submit with the saved license and saved vehicle sends no files.
  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Keep my saved license'));
  for (const [id, value] of [['purpose', 'Meeting'], ['visiting', 'Registrar']]) {
    const input = [...document.querySelectorAll('.guest-field')].find(field => field.textContent.startsWith(id === 'purpose' ? 'Purpose' : 'Person')).querySelector('input');
    await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
  }
  await act(async () => document.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
  const submitted = calls.find(call => call.url === '/api/guest/requests')?.options.body;
  assert.ok(submitted, 'Request submitted');
  assert.equal(submitted.get('license_source'), 'saved');
  assert.equal(submitted.get('vehicle_source'), 'saved');
  assert.equal(submitted.get('saved_vehicle_id'), '7');
  assert.equal(submitted.get('license'), null); assert.equal(submitted.get('or'), null);
});

test('a first-time or expired self-driving visitor gets the license upload directly, with no license dropdown', async () => {
  await renderForm({ personal_license: null, drivers: [], vehicles: [] });
  assert.ok(document.querySelector('[aria-label="Upload Your Driver\'s License"]'));
  assert.equal(document.getElementById('driver-license-source'), null);
  assert.equal(document.getElementById('vehicle-source').value, 'upload', 'No saved vehicles: upload directly');
  assert.ok(document.querySelector('[aria-label="Upload Official Receipt (OR)"]') && document.querySelector('[aria-label="Upload Certificate of Registration (CR)"]'));

  await act(async () => root.unmount()); root = createRoot(document.querySelector('main')); cache = new Map();
  await renderForm({ personal_license: license(1, 'ANA MARIA CRUZ', today > '2000-01-01' ? '2000-01-01' : today), drivers: [], vehicles: [car] });
  assert.match(text(), /expires before the visit date\. Upload your renewed license\./);
  assert.ok(document.querySelector('[aria-label="Upload Your Driver\'s License"]'));
  assert.equal(document.getElementById('saved-vehicle').value, '7', 'Vehicle documents are preserved');
});

test('another driver can be chosen from saved drivers or uploaded, independently of the vehicle', async () => {
  await renderForm({ personal_license: license(1, 'ANA MARIA CRUZ'), drivers: [license(2, 'JUAN REYES'), license(5, 'MARCO SANTOS')], vehicles: [car] });
  await choose('driver-choice', 'other');
  assert.deepEqual(options('driver-license-source'), ["Use Saved Driver's License", "Upload New Driver's License"]);
  assert.deepEqual(options('saved-driver'), ['Select a driver', 'JUAN REYES', 'MARCO SANTOS'], 'The visitor is not listed as a designated driver');
  await choose('saved-driver', '5');
  assert.match(text(), /MARCO SANTOS/);
  assert.equal(document.getElementById('saved-vehicle').value, '7', 'Changing the driver keeps the vehicle');

  await choose('driver-license-source', 'upload');
  assert.ok(document.querySelector('[aria-label="Upload Driver\'s License Photo"]'));
  assert.equal(document.getElementById('saved-driver'), null);
  assert.equal(document.getElementById('saved-vehicle').value, '7');

  await choose('vehicle-source', 'upload');
  assert.ok(document.querySelector('[aria-label="Upload Official Receipt (OR)"]'));
  assert.ok(document.querySelector('[aria-label="Upload Driver\'s License Photo"]'), 'Changing the vehicle keeps the driver choice');
});

test('an expired saved registration asks only for the renewed OR and keeps the saved CR', async () => {
  await renderForm({ personal_license: license(1, 'ANA MARIA CRUZ'), drivers: [], vehicles: [{ ...car, registration_valid_until: '2000-01-01' }] });
  assert.match(text(), /Upload the renewed Official Receipt \(OR\)\. The saved CR is kept\./);
  assert.ok(document.querySelector('[aria-label="Upload Official Receipt (OR)"]'));
  assert.equal(document.querySelector('[aria-label="Upload Certificate of Registration (CR)"]'), null);
});

test('the visitor profile is one read-only list with Edit Contact and Update Password dialogs', async () => {
  responses = {};
  const { VisitorProfile } = load('pages/GuestDashboardPage');
  const profile = { user_code: 'GST-0001', email: 'ana@example.test', full_name: 'Ana Maria Cruz', first_name: 'Ana Maria Cruz', middle_name: null, last_name: '', contact_number: '09171234567', affiliation: null, member_since: null };
  await act(async () => root.render(React.createElement(VisitorProfile, { profile, onSaved: async () => {} })));
  for (const value of ['Ana Maria Cruz', 'GST-0001', 'Guest / Visitor', 'ana@example.test', '09171234567']) assert.match(text(), new RegExp(value));
  assert.equal(document.querySelectorAll('input').length, 0, 'No permanently displayed editable fields');
  const buttons = [...document.querySelectorAll('button')].map(b => b.textContent);
  assert.deepEqual(buttons, ['Edit Contact', 'Update Password']);

  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Edit Contact'));
  assert.equal(document.querySelector('input[type="tel"]').value, '09171234567', 'Saved contact is pre-filled');
  assert.ok([...document.querySelectorAll('button')].some(b => b.textContent === 'Change'), 'Email change with verification');
  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Cancel'));

  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Update Password'));
  const fields = ['current-password', 'new-password', 'confirm-new-password'].map(id => document.getElementById(id));
  assert.ok(fields.every(field => field.type === 'password' && field.required));
  for (const label of ['Current Password', 'New Password', 'Confirm New Password']) assert.ok([...document.querySelectorAll('label')].some(l => l.textContent === label + '*'), `${label} *`);
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(fields[0], 'secret'); fields[0].dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
  await click(document.querySelector('[aria-label="Show new password"]'));
  assert.equal(fields[1].type, 'text'); assert.equal(fields[0].type, 'password'); assert.equal(fields[2].type, 'password');
  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Cancel'));
  await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Update Password'));
  assert.equal(document.getElementById('current-password').value, '', 'Sensitive fields are cleared when the dialog closes');
});
