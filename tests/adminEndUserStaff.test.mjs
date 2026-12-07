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

// Mobile number input, password visibility, Manual Entry vehicle selection, End User profile, renewal and admin removals.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, cache, responses, calls, role;
class ApiError extends Error { constructor(message, fieldErrors = {}) { super(message); this.fieldErrors = fieldErrors; } }
const stubs = {
  '/lib/apiClient': () => ({ ApiError, apiBlob: async () => new Blob(['x']),
    apiRequest: async (url, options = {}) => { calls.push({ url, options }); const key = Object.keys(responses).find(k => url.startsWith(k)); return key ? responses[key] : {}; } }),
  '/context/AuthContext': () => ({ useAuth: () => ({ user: { role, name: 'Test User' }, logout: async () => {} }), roleLabel: r => r === 'parking_staff' ? 'Parking Staff' : r[0].toUpperCase() + r.slice(1) }),
  '/lib/liveSync': () => ({
    useLiveSync: () => ({ refreshNow: () => {} }),
    useLiveLoad: (load, _topics, set, setError) => { React.useEffect(() => { load().then(set, e => setError(e.message)); }, [load]); return async () => set(await load()); },
  }),
};
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += [".tsx", ".ts", ".js"].find(ext => fs.existsSync(resolved + ext));
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  cache.set(resolved, module.exports);
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    const stub = Object.keys(stubs).find(key => name.endsWith(key));
    if (stub) return stubs[stub]();
    if (name === 'react-router-dom') return { Link: ({ children }) => React.createElement('a', null, children), useNavigate: () => () => {} };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const click = async node => { await act(async () => node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))); await settle(); };
const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text);
async function type(input, value) {
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); input.dispatchEvent(new dom.window.KeyboardEvent('keyup', { bubbles: true })); });
}
async function paste(input, text) {
  await act(async () => { const event = new dom.window.Event('paste', { bubbles: true, cancelable: true }); event.clipboardData = { getData: () => text }; input.dispatchEvent(event); });
}
async function choose(select, value) {
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set.call(select, value); select.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await settle();
}

beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'FormData', 'File', 'Blob', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.querySelector('main')); cache = new Map(); calls = []; responses = {}; role = 'student';
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('mobile numbers accept at most 11 digits, keep the leading zero, and normalize pasted +63 numbers', async () => {
  const { MobileInput, mobileDigits } = load('components/ui');
  assert.equal(mobileDigits('091234567890'), '09123456789');
  assert.equal(mobileDigits('09123ABCDE9'), '091239');
  assert.equal(mobileDigits('+63 912 345 6789'), '09123456789');
  function Field() { const [value, setValue] = React.useState(''); return React.createElement(MobileInput, { label: 'Mobile Number', required: true, value, onValueChange: setValue }); }
  await act(async () => root.render(React.createElement(Field)));
  const input = document.querySelector('input');
  assert.equal(input.type, 'tel'); assert.equal(input.maxLength, 11); assert.equal(input.inputMode, 'numeric');
  assert.match(document.querySelector('label').textContent, /Mobile Number\*/);
  await paste(input, '+63 (912) 345-6789 ext');
  assert.equal(input.value, '09123456789');
  await paste(input, '0912345678901234');
  assert.equal(input.value, '09123456789');
});

test('password fields are hidden by default and each eye toggles only its own field', async () => {
  const { PasswordInput } = load('components/ui');
  await act(async () => root.render(React.createElement('form', null,
    React.createElement(PasswordInput, { label: 'New password', required: true, value: 'a', onChange: () => {} }),
    React.createElement(PasswordInput, { label: 'Confirm new password', required: true, value: 'a', onChange: () => {} }))));
  const [first, second] = document.querySelectorAll('input');
  assert.equal(first.type, 'password'); assert.equal(second.type, 'password');
  let submitted = 0; document.querySelector('form').addEventListener('submit', e => { submitted++; e.preventDefault(); });
  const show = button('Show new password');
  assert.equal(show.type, 'button'); assert.equal(show.getAttribute('aria-pressed'), 'false');
  await click(show);
  assert.equal(first.type, 'text'); assert.equal(second.type, 'password');
  assert.ok(button('Hide new password'), 'Eye-off (hide) once visible');
  await click(button('Show confirm new password'));
  assert.equal(second.type, 'text');
  await click(button('Hide new password'));
  assert.equal(first.type, 'password'); assert.equal(second.type, 'text');
  assert.equal(submitted, 0);
});

test('Manual Entry lists each user once: one vehicle is automatic, several need a plate choice, an inside vehicle is the exit vehicle', async () => {
  const v = (plate, vehicle, extra = {}) => ({ name: 'Owner', vehicle, plate, parked: false, restriction: null, manual_target: 'target-' + plate, ...extra });
  responses['/api/staff/access-records/vehicles'] = { meta: { current_page: 1, last_page: 1, per_page: 10, total: 3 }, data: [
    { name: 'Andrea Reyes', vehicles: [v('ABC 1234', 'Honda Click 125'), v('XYZ 5678', 'Toyota Vios'), v('DEF 9012', 'Yamaha NMAX', { restriction: 'Registration expired.' })] },
    { name: 'Ben Cruz', vehicles: [v('JKL 1111', 'Suzuki Raider')] },
    { name: 'Carla Diaz', vehicles: [v('MNO 2222', 'Honda Beat'), v('PQR 3333', 'Mitsubishi Mirage', { parked: true })] },
  ] };
  const { default: StaffVehicleRecords } = load('components/StaffVehicleRecords');
  await act(async () => root.render(React.createElement(StaffVehicleRecords)));
  await settle(); await act(async () => new Promise(r => setTimeout(r, 300))); await settle();
  assert.ok(calls.some(c => c.url.includes('group=owner')), 'Grouped by user');

  const select = document.querySelector('select[aria-label="Vehicle presented by Andrea Reyes"]');
  assert.deepEqual([...select.options].map(o => o.textContent), ['Select plate number', 'ABC 1234 — Honda Click 125', 'XYZ 5678 — Toyota Vios', 'DEF 9012 — Yamaha NMAX (Restricted)']);
  assert.equal(select.value, '', 'No vehicle is chosen automatically');
  assert.ok([...select.options].find(o => o.value === 'DEF 9012').disabled, 'Restricted vehicles cannot be chosen for entry');
  const andreaEntry = () => [...document.querySelectorAll('button')].filter(b => b.textContent.startsWith('Manual Entry'))[0];
  assert.equal(andreaEntry().disabled, true);
  await choose(select, 'XYZ 5678');
  assert.equal(andreaEntry().disabled, false);
  assert.match(document.body.textContent, /Toyota Vios/);

  assert.equal(document.querySelector('select[aria-label="Vehicle presented by Ben Cruz"]'), null, 'A single vehicle needs no dropdown');
  assert.match(document.body.textContent, /JKL 1111/);
  assert.equal(document.querySelector('select[aria-label="Vehicle presented by Carla Diaz"]'), null, 'The vehicle inside is the only choice');
  assert.ok(button('Manual Exit for PQR 3333'));

  await click(andreaEntry());
  assert.match(document.querySelector('[role="dialog"]').textContent, /Toyota Vios.*XYZ 5678/);
  assert.match(document.querySelector('[role="dialog"]').textContent, /Eligible/);
});

test('the End User profile is one read-only list with Edit Contact and Update Password dialogs', async () => {
  responses['/api/profile'] = { data: { name: 'Maria Santos', first_name: 'Maria', middle_name: null, last_name: 'Santos', suffix: null, email: 'maria@dyci.edu.ph', id_number: '2024-00012',
    department: 'College of Computer Studies', contact_number: '09171234567', account_status: 'active', registration_category: 'college', year_level: '3', section: null,
    classification: 'Student', program_or_position: 'BS Information Technology', lrn: null, strand: null } };
  const { default: Profile } = load('pages/app/Profile');
  await act(async () => root.render(React.createElement(Profile)));
  await settle();
  for (const text of ['Maria Santos', '2024-00012', 'Student', 'maria@dyci.edu.ph', '09171234567', 'College of Computer Studies', 'BS Information Technology', 'Year Level']) assert.match(document.body.textContent, new RegExp(text));
  assert.doesNotMatch(document.body.textContent, /LRN|Track \/ Strand|Change Password/, 'No fields that do not apply, no separate password card');
  assert.equal(document.querySelectorAll('input').length, 0, 'Read-only until a dialog is opened');
  await click(button('Edit Contact'));
  const mobile = document.querySelector('[role="dialog"] input[type="tel"]');
  assert.equal(mobile.value, '09171234567'); assert.equal(mobile.maxLength, 11);
  await click(button('Cancel'));
  await click(button('Update Password'));
  const fields = [...document.querySelectorAll('[role="dialog"] input')];
  assert.equal(fields.length, 3);
  assert.ok(fields.every(f => f.type === 'password' && f.required));
  await click(button('Show new password'));
  assert.deepEqual(fields.map(f => f.type), ['password', 'text', 'password']);
});

test('renewal actions appear only after expiry, and admin views drop the USB reader card and Status filter', () => {
  const read = file => fs.readFileSync(path.join(src, file), 'utf8');
  const vehicles = read('pages/app/VehicleManagement.tsx');
  assert.match(vehicles, /\{isPast\(vehicle\.validity\) && <Button[^>]*onClick=\{\(\) => setRenewingVehicle\(vehicle\)\}>Update OR\/CR/);
  assert.match(vehicles, /\(!licenseVerified \|\| isPast\(licenseExpiry\)\) && <Button/);
  assert.match(vehicles, />View License</);
  assert.match(read('pages/app/RFIDManagement.tsx'), /tab !== 'RFID Credentials' && <Card/);
  assert.doesNotMatch(read('pages/app/Reports.tsx'), /Record status/);
  assert.doesNotMatch(read('lib/reportConfig.ts'), /"status"\]|"status",/);
});
