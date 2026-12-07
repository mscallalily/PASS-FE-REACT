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

// Guest registration password toggles, the document viewer and the simplified visit request form.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
const read = file => fs.readFileSync(path.join(src, file), 'utf8');
let dom, root, cache;
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/http')) return { jsonFetch: async () => ({}) };
    if (name.endsWith('/EmailCodeVerification')) return { default: () => null };
    if (name.endsWith('/Brand')) return { BrandLockup: () => null };
    if (name === 'react-router-dom') return { Link: ({ children }) => React.createElement('a', null, children), useNavigate: () => () => {} };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const click = node => act(async () => node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'FormData', 'File', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.URL.createObjectURL = () => 'blob:preview'; dom.window.URL.revokeObjectURL = () => {};
  globalThis.URL.createObjectURL = () => 'blob:preview'; globalThis.URL.revokeObjectURL = () => {};
  root = createRoot(document.querySelector('main')); cache = new Map();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('both password fields are hidden by default and toggle independently without submitting', async () => {
  const { default: GuestRegisterPage } = load('pages/GuestRegisterPage');
  await act(async () => root.render(React.createElement(GuestRegisterPage)));
  assert.doesNotMatch(document.body.textContent, /Account creation is not parking approval/);
  const password = document.querySelector('[aria-label="Password"]'), confirm = document.querySelector('[aria-label="Confirm Password"]');
  assert.equal(password.type, 'password'); assert.equal(confirm.type, 'password');
  let submitted = 0; document.querySelector('form').addEventListener('submit', event => { submitted++; event.preventDefault(); });

  await click(document.querySelector('[aria-label="Show password"]'));
  assert.equal(password.type, 'text'); assert.equal(confirm.type, 'password');
  assert.equal(document.querySelector('[aria-label="Hide password"]').getAttribute('aria-pressed'), 'true');
  await click(document.querySelector('[aria-label="Show confirm password"]'));
  assert.equal(confirm.type, 'text');
  await click(document.querySelector('[aria-label="Hide password"]'));
  assert.equal(password.type, 'password'); assert.equal(confirm.type, 'text');
  assert.equal(submitted, 0);
  for (const button of document.querySelectorAll('[aria-label$="password"]')) if (button.tagName === 'BUTTON') assert.equal(button.type, 'button');
});

test('a selected document photo is a thumbnail that opens a zoomable viewer and can be replaced', async () => {
  const { default: FileUpload } = load('components/FileUpload');
  let changed = 'unchanged';
  const file = new File(['x'], 'license.jpg', { type: 'image/jpeg' });
  await act(async () => root.render(React.createElement(FileUpload, { label: "Driver's License", file, onChange: f => { changed = f; }, onError: () => {}, preview: true, viewer: true, capture: true })));
  const open = document.querySelector(`[aria-label="View Driver's License at full size"]`);
  assert.ok(open, 'thumbnail button'); assert.equal(open.type, 'button');
  await click(open);
  assert.ok(document.querySelector('[aria-label="Zoom in"]'), 'viewer with zoom');
  assert.match(document.body.textContent, /100%/);
  await click(document.querySelector('[aria-label="Zoom in"]'));
  assert.match(document.body.textContent, /150%/);
  assert.equal(changed, 'unchanged', 'Viewing never changes the selected file');
  await click(document.querySelector('[aria-label="Remove file"]'));
  assert.equal(changed, null);
});

test('the visit request form has no expected arrival or departure fields and uses the document viewer', () => {
  const page = read('pages/GuestDashboardPage.tsx');
  assert.doesNotMatch(page, /arrival_time|departure_time|Expected Arrival|Expected Departure|Approval is required/);
  assert.match(page, /preview viewer capture/);
  assert.match(page, /Awaiting Parking Staff approval\./);
  assert.match(page, /\/api\/guest\/profile\/email\/confirm/);
  const map = read('components/ParkingAvailabilityMap.tsx');
  assert.doesNotMatch(map, /sensor slots are offline|Counts combine recorded|Sensor uncertain/);
});
