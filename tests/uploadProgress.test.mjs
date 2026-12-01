import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const code = ts.transpileModule(readFileSync(new URL('../src/lib/http.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { uploadJson } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
let current;
class FakeXHR {
  upload = {}; headers = {}; status = 200; responseText = '{"received":true}';
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(name, value) { this.headers[name] = value; }
  getResponseHeader() { return this.contentType ?? 'application/json'; }
  send(body) { this.body = body; current = this; }
}
beforeEach(() => { globalThis.XMLHttpRequest = FakeXHR; });
test('reports actual bytes, preserves the registration key and waits for server verification', async () => {
  const values = [], form = new FormData(); form.append('file', new Blob(['image']), 'id.jpg');
  const promise = uploadJson('/registration/license', form, { 'X-Registration-Key': 'test-key' }, value => values.push(value));
  current.upload.onprogress({ lengthComputable: true, loaded: 25, total: 100 });
  current.upload.onload();
  assert.deepEqual(values, [0, 25, 100]);
  assert.equal(current.headers['X-Registration-Key'], 'test-key');
  assert.equal(current.headers['Content-Type'], undefined); // The browser supplies the boundary.
  let resolved = false; promise.then(() => { resolved = true; });
  await Promise.resolve(); assert.equal(resolved, false);
  current.onload(); assert.deepEqual(await promise, { received: true });
});
test('uses indeterminate progress when byte totals are unknown', async () => {
  const values = [], promise = uploadJson('/upload', new FormData(), {}, value => values.push(value));
  current.upload.onprogress({ lengthComputable: false, loaded: 7, total: 0 });
  current.onload(); await promise;
  assert.deepEqual(values, [0, null]);
});
test('preserves validation errors and actionable proxy upload limits', async () => {
  let promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.status = 422; current.responseText = '{"errors":{"school_id_file":["Choose a clearer photo"]}}'; current.onload();
  await assert.rejects(promise, error => error.status === 422 && error.fieldErrors.school_id_file === 'Choose a clearer photo');
  promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.status = 413; current.contentType = 'text/html'; current.responseText = '<h1>Too large</h1>'; current.onload();
  await assert.rejects(promise, error => error.code === 'upload_too_large');
});
test('never retries timed-out or interrupted uploads', async () => {
  let promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.ontimeout(); await assert.rejects(promise, error => error.code === 'request_timeout');
  promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.onerror(); await assert.rejects(promise, error => error.code === 'network_error');
});
test('rejects non-JSON success responses instead of reporting a completed upload', async () => {
  const promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.contentType = 'text/html'; current.responseText = '<html>Proxy error</html>'; current.onload();
  await assert.rejects(promise, error => error.code === 'invalid_response');
});
test('handles empty successful responses and incomplete HTTP status without hanging', async () => {
  let promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.status = 204; current.responseText = ''; current.onload();
  assert.equal(await promise, undefined);
  promise = uploadJson('/upload', new FormData(), {}, () => {});
  current.status = 0; current.onload();
  await assert.rejects(promise, error => error.code === 'network_error');
});
