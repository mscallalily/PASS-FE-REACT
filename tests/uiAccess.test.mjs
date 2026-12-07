import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import QRCode from 'qrcode';

const require = createRequire(import.meta.url);
let dom, root, host, streams, callbacks, requests, camera, decoder;
const components = new Map();
function load(file) {
  if (components.has(file)) return components.get(file);
  const source = fs.readFileSync(new URL(`../src/components/${file}.${file === 'useDialogFocus' ? 'ts' : 'tsx'}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name.endsWith('.css')) return {};
    if (name === '@zxing/browser') return { BrowserQRCodeReader: class {
      async decodeFromStream(stream, video, callback) {
        callbacks.push(callback);
        return decoder;
      }
    } };
    if (name === './ui') return load('ui');
    if (name === './useDialogFocus') return load('useDialogFocus');
    return require(name);
  }, module, module.exports);
  components.set(file, module.exports);
  return module.exports;
}
const click = async text => {
  const button = [...host.querySelectorAll('button')].find(node => node.textContent === text);
  assert.ok(button, `Button not found: ${text}`);
  await act(async () => button.click());
};
const flush = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
beforeEach(() => {
  dom = new JSDOM('<button id="opener">Open</button><main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    Object.defineProperty(globalThis, key, { configurable: true, value: typeof dom.window[key] === 'function' && key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  window.HTMLElement.prototype.getClientRects = () => [{ width: 20, height: 20 }];
  streams = []; callbacks = []; requests = [];
  decoder = { stops: 0, stop() { this.stops++; } };
  camera = async constraints => {
    requests.push(constraints);
    const track = { stopped: false, stop() { this.stopped = true; } };
    const stream = { getTracks: () => [track], track };
    streams.push(stream);
    return stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: constraints => camera(constraints) }, configurable: true });
  host = document.querySelector('main'); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('camera scans once, releases its stream, and never records a gate action', async () => {
  const Scanner = load('QrScanner').default, found = [];
  await act(async () => root.render(React.createElement(Scanner, { onScan: value => found.push(value) })));
  assert.equal(requests.length, 0);
  await click('Scan QR with camera');
  await act(async () => { callbacks[0]({ getText: () => '  PASS-123\n' }, null, decoder); callbacks[0]({ getText: () => 'PASS-123' }, null, decoder); });
  assert.deepEqual(found, ['PASS-123']);
  assert.equal(streams[0].track.stopped, true);
  assert.equal(host.querySelector('video'), null);
});
test('camera permission denied gives a usable retry', async () => {
  camera = async () => { const e = new Error('Permission denied'); e.name = 'NotAllowedError'; throw e; };
  await act(async () => root.render(React.createElement(load('QrScanner').default, { onScan() {} })));
  await click('Scan QR with camera');
  assert.match(host.querySelector('[role="alert"]').textContent, /permission was denied/);
  assert.ok([...host.querySelectorAll('button')].some(b => b.textContent === 'Scan QR with camera'));
});
test('camera stream obtained after navigation is immediately stopped', async () => {
  let resolve;
  camera = () => new Promise(done => { resolve = done; });
  await act(async () => root.render(React.createElement(load('QrScanner').default, { onScan() { assert.fail('Scan after unmount'); } })));
  await click('Scan QR with camera');
  await act(async () => root.render(null));
  const track = { stopped: false, stop() { this.stopped = true; } };
  await act(async () => resolve({ getTracks: () => [track] }));
  assert.equal(track.stopped, true);
  assert.equal(callbacks.length, 0);
});
test('switching cameras and disabling scanning releases the previous camera', async () => {
  const Scanner = load('QrScanner').default;
  await act(async () => root.render(React.createElement(Scanner, { onScan() {} })));
  await click('Scan QR with camera');
  await click('Switch camera');
  assert.equal(streams[0].track.stopped, true);
  assert.equal(requests[1].video.facingMode.ideal, 'user');
  await act(async () => root.render(React.createElement(Scanner, { onScan() {}, disabled: true })));
  assert.equal(streams[1].track.stopped, true);
});
test('insecure pages explain the camera requirement without requesting a camera', async () => {
  Object.defineProperty(window, 'isSecureContext', { value: false });
  await act(async () => root.render(React.createElement(load('QrScanner').default, { onScan() {} })));
  await click('Scan QR with camera');
  assert.match(host.textContent, /HTTPS or localhost/);
  assert.equal(requests.length, 0);
});
test('modal traps Tab in both directions, handles Escape, and restores focus', async () => {
  const Modal = load('ui').Modal;
  const opener = document.getElementById('opener'); opener.focus();
  let closes = 0;
  await act(async () => root.render(React.createElement(Modal, { open: true, title: 'Test dialog', onClose: () => closes++ }, React.createElement('button', {}, 'Last'))));
  await flush();
  const close = host.querySelector('[aria-label="Close"]'), last = [...host.querySelectorAll('button')].at(-1);
  assert.equal(document.activeElement, close);
  close.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  assert.equal(document.activeElement, last);
  last.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(document.activeElement, close);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(closes, 1);
  await act(async () => root.render(null));
  assert.equal(document.activeElement, opener);
});
test('Escape closes only the top nested dialog', async () => {
  const Modal = load('ui').Modal; const closed = [];
  await act(async () => root.render(React.createElement(Modal, { open: true, title: 'Outer', onClose: () => closed.push('outer') },
    React.createElement(Modal, { open: true, title: 'Inner', onClose: () => closed.push('inner') }, 'Details'))));
  await flush();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.deepEqual(closed, ['inner']);
});

test('the installed QR decoder reads the same pass code emitted by the guest QR renderer', () => {
  const { RGBLuminanceSource, BinaryBitmap, HybridBinarizer, QRCodeReader } = require('@zxing/library');
  const code = '45109880-5ced-457e-9982-35f4b5567635';
  const qr = QRCode.create(code, { errorCorrectionLevel: 'M' });
  const scale = 6, margin = 4, width = (qr.modules.size + margin * 2) * scale;
  const pixels = new Uint8ClampedArray(width * width).fill(255);
  for (let y = 0; y < qr.modules.size; y++) for (let x = 0; x < qr.modules.size; x++) {
    if (!qr.modules.get(y, x)) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) pixels[((y + margin) * scale + dy) * width + (x + margin) * scale + dx] = 0;
  }
  const result = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, width))));
  assert.equal(result.getText(), code);
});
