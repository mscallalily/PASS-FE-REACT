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
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { JSDOM } from 'jsdom';

// Phase 2: one Reports and Analytics page with a report selector, per-report filters, scoped exports and chart drill-down.
const require = createRequire(import.meta.url), src = fileURLToPath(new URL('../src/', import.meta.url));
let dom, root, host, calls, blobs, cache, location;

function reportFor(url) {
  const q = new URL(url, 'https://pass.example').searchParams;
  const category = q.get('category');
  const columns = category === 'releases' ? { occurred_at: 'Requested', plate_number: 'Plate', status: 'Status', staff: 'Responsible staff' } : { occurred_at: 'Date', plate_number: 'Plate', status: 'Status' };
  return {
    data: [{ record_id: 1, occurred_at: '2026-12-01T02:00:00Z', plate_number: 'ABC 1234', status: category === 'releases' ? 'used' : 'completed', staff: 'Cruz, Ana' }],
    summary: [{ label: 'Matching records', value: 1 }],
    charts: { daily: [{ label: '2026-12-01', cars: 1, motorcycles: 0, records: 1 }], status: [{ name: 'granted', value: 3 }, { name: 'denied', value: 1 }], hourly: [], heatmap: [], vehicle_types: [{ name: 'car', value: 1 }], user_types: [], areas: [] },
    meta: { title: 'Report', generated_at: '2026-12-01T00:00:00Z', generated_by: 'Admin', date_basis: 'Basis', columns, notes: [] },
    pagination: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    snapshot: { overall: { capacity: 10, occupied: 1, available: 9, maintenance: 0, occupancy_percent: 10 }, inside: { total: 1, consistent: true }, areas: [], today_entries: 1, today_exits: 0, today_denied: 0, status: 'Available', campus_date: '2026-12-01' },
    areas: [{ parking_area_id: 1, area_name: 'Car Parking Area', category: 'car' }, { parking_area_id: 2, area_name: 'Motorcycle Parking Area', category: 'motorcycle' }],
  };
}
function load(file) {
  let resolved = path.resolve(src, file);
  if (!path.extname(resolved)) resolved += fs.existsSync(resolved + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(resolved)) return cache.get(resolved);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/apiClient')) return {
      apiRequest: async (url) => { calls.push(url); return reportFor(url); },
      apiBlob: async (url) => { blobs.push(url); return new Blob(['a,b'], { type: 'text/csv' }); },
    };
    if (name.startsWith('.')) return load(path.relative(src, path.resolve(path.dirname(resolved), name)));
    return require(name);
  }, module, module.exports);
  cache.set(resolved, module.exports); return module.exports;
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
const select = (name) => host.querySelector(`select[aria-label="${name}"]`);
const params = (url) => new URL(url, 'https://pass.example').searchParams;
async function choose(name, value) {
  const node = select(name); assert.ok(node, 'Missing select ' + name);
  await act(async () => { node.value = value; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await settle();
}
async function clickButton(text) {
  const b = [...host.querySelectorAll('button')].find(node => node.textContent.trim() === text); assert.ok(b, 'Missing ' + text);
  await act(async () => b.click()); await settle();
}
async function apply() {
  const form = host.querySelector('form');
  await act(async () => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))); await settle();
}
function Spy() { location = useLocation(); return null; }
async function render(url) {
  const Reports = load('pages/app/Reports').default;
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [url] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/app/reports', element: React.createElement(React.Fragment, null, React.createElement(Reports), React.createElement(Spy)) })))));
  await settle();
}
beforeEach(() => {
  dom = new JSDOM('<main></main>', { url: 'https://pass.example', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'FormData', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, key, { configurable: true, value: key.endsWith('AnimationFrame') ? dom.window[key].bind(dom.window) : dom.window[key] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = () => {};
  host = document.querySelector('main'); root = createRoot(host); calls = []; blobs = []; cache = new Map();
});
afterEach(async () => { await act(async () => root.unmount()); dom.window.close(); });

test('one report selector replaces the old category tabs, and each report shows only its own filters', async () => {
  await render('/app/reports');
  assert.equal(params(calls.at(-1)).get('category'), 'overview', 'Parking transactions is the default report');
  assert.ok(select('Report'), 'A single report selector');
  assert.ok(select('Access method') && select('Parking category'));
  assert.equal(select('Parking area'), null, 'Vehicle type and parking area are one Parking category filter');
  assert.equal(select('Vehicle type'), null);

  await choose('Report', 'releases');
  const q = params(calls.at(-1));
  assert.equal(q.get('category'), 'releases');
  assert.equal(select('Parking category'), null, 'Parking category does not apply to emergency releases');
  assert.equal(select('Record status'), null, 'Reports and Analytics has no Status filter');
  assert.match(host.querySelector('input[aria-label="Search records"]').placeholder, /staff/);
  assert.match(host.textContent, /Responsible staff/);

  await choose('Report', 'rfid-access');
  assert.equal(params(calls.at(-1)).get('dataset'), 'scans');
  assert.ok(select('Entry or exit'), 'RFID access records filter by entry or exit');

  await choose('Report', 'archived-users');
  assert.equal(params(calls.at(-1)).get('dataset'), 'users');
  assert.equal(select('Record status'), null, 'Archived records have no active status filter');
  assert.equal(select('Entry or exit'), null);
});

test('exports send only the selected report and its applied filters', async () => {
  await render('/app/reports?view=reports&category=releases&status=rejected&date_from=2026-12-01&date_to=2026-12-01&vehicle_type=car');
  await clickButton('CSV');
  const q = params(blobs[0]);
  assert.equal(q.get('category'), 'releases');
  assert.equal(q.get('status'), null, 'Reports have no status filter, even from an old link');
  assert.equal(q.get('format'), 'csv');
  assert.equal(q.get('vehicle_type'), null, 'A filter that does not apply to the report is never sent');
  await clickButton('Excel');
  assert.equal(params(blobs[1]).get('format'), 'excel');
});

test('analytics charts read real report data, legends toggle and segments drill into report records', async () => {
  await render('/app/reports?view=analytics&chart=rfid-status&date_from=2026-11-01&date_to=2026-11-30');
  const q = params(calls.at(-1));
  assert.deepEqual([q.get('category'), q.get('dataset'), q.get('date_from')], ['rfid', 'scans', '2026-11-01']);
  assert.equal(host.querySelector('button[aria-label="Export this report"]'), null);
  assert.equal([...host.querySelectorAll('button')].some(b => b.textContent.trim() === 'CSV'), false, 'Exports belong to the Reports view');

  const granted = [...host.querySelectorAll('button[aria-pressed]')].find(b => b.textContent.startsWith('Granted'));
  assert.ok(granted, 'Clickable legend item');
  await act(async () => granted.click());
  assert.equal(granted.getAttribute('aria-pressed'), 'false', 'Legend toggles the series');

  await choose('Chart', 'usage');
  assert.equal(params(calls.at(-1)).get('category'), 'overview');
  await choose('Chart', 'releases');
  assert.equal(params(calls.at(-1)).get('category'), 'releases');

  // Switching to Reports keeps the dates and opens the same type of records.
  await clickButton('Reports');
  assert.equal(params(location.search).get('view'), 'reports');
  assert.equal(params(location.search).get('date_from'), '2026-11-01');
});

test('legacy report links map onto the consolidated report types and bucket labels become date ranges', () => {
  const config = load('lib/reportConfig');
  assert.equal(config.legacyReportType('overview'), 'transactions');
  assert.equal(config.legacyReportType('rfid'), 'rfid-access');
  assert.equal(config.legacyReportType('visitors'), 'visitors');
  assert.equal(config.legacyReportType('audit'), null, 'Audit moved to Audit Logs');
  assert.deepEqual(config.bucketRange('2026-11', 'month', '2026-11-05', '2026-12-31'), { date_from: '2026-11-05', date_to: '2026-11-30' });
  assert.deepEqual(config.bucketRange('2026-W45', 'week', '2026-01-01', '2026-12-31'), { date_from: '2026-11-02', date_to: '2026-11-08' });
  assert.deepEqual(config.bucketRange('2026-12-03', 'day', '2026-12-01', '2026-12-31'), { date_from: '2026-12-03', date_to: '2026-12-03' });
});

test('Parking category is sent as the vehicle type, or as the matching area where a report has no vehicle type', async () => {
  await render('/app/reports?view=reports&category=transactions&date_from=2026-12-01&date_to=2026-12-01');
  assert.deepEqual([...select('Parking category').options].map(o => o.textContent), ['All', 'Car', 'Motorcycle']);
  await choose('Parking category', 'motorcycle');
  await apply();
  let q = params(calls.at(-1));
  assert.deepEqual([q.get('vehicle_type'), q.get('area_id')], ['motorcycle', null]);

  await choose('Report', 'rfid-devices');
  await choose('Parking category', 'motorcycle');
  await apply();
  q = params(calls.at(-1));
  assert.deepEqual([q.get('vehicle_type'), q.get('area_id')], [null, '2']);
  assert.equal(select('Parking category').value, 'motorcycle');
});

test('no Group by control and no summary cards; charts group automatically by the period length', async () => {
  await render('/app/reports?view=analytics&chart=usage&date_from=2026-06-01&date_to=2026-11-30&group_by=week');
  assert.equal(select('Group charts by'), null);
  assert.equal(params(calls.at(-1)).get('group_by'), null, 'The server groups automatically');
  assert.equal(host.querySelector('section[aria-label="Parking now"]'), null);
  assert.ok(host.querySelector('.recharts-responsive-container') || /No records/.test(host.textContent), 'The chart remains');
  await clickButton('Reports');
  assert.equal(host.querySelector('section[aria-label="Report summary"]'), null);
  assert.ok([...host.querySelectorAll('button')].some(b => b.textContent.startsWith('View')), 'The report records remain');
  const config = load('lib/reportConfig');
  assert.deepEqual(['2026-12-01:2026-12-31', '2026-10-01:2026-12-31', '2026-06-01:2026-12-31'].map(p => config.autoGroupBy(...p.split(':'))), ['day', 'week', 'month']);
});

test('old Records & History links open the Record change history report for the same record', () => {
  const config = load('lib/reportConfig');
  const target = (query) => new URL(config.recordHistoryReport(new URLSearchParams(query), '2026-12-05'), 'https://pass.example');
  const a = target('record_type=users&record_id=7&scope=all');
  assert.equal(a.pathname, '/app/reports');
  assert.deepEqual(['view', 'category', 'search', 'date_from', 'date_to'].map(k => a.searchParams.get(k)), ['reports', 'history', 'users #7', '2025-12-05', '2026-12-05']);
  assert.equal(target('revision_id=912').searchParams.get('search'), '912');
  assert.equal(target('').searchParams.get('search'), null);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /pages\/app\/Records/, 'The Records page is no longer routed');
  assert.match(app, /path="records\/history" element={<RoleRoute roles={\['admin'\]}><RecordHistoryRedirect \/>/);
});
