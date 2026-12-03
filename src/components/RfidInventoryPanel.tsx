import RfidAuditPanel from './RfidAuditPanel';
import React, { useEffect, useRef, useState } from 'react';
import { Card, Badge, Table, SearchBar, StatCard, Input, Button, Modal } from './ui';
import '../styles/rfid-inventory.css';
import { apiRequest } from '../lib/apiClient';
import { useTopicVersion } from '../lib/liveSync';
import { formatCampusDateTime } from '../lib/datetime';
import ListPager from './ListPager';
import { listMeta, listPath, type ListMeta } from '../lib/listPage';
import { Package, Link2, BadgeCheck, Ban, Clock, ScanLine, Copy, Check, Car, ArrowRight, History, AlertTriangle } from 'lucide-react';

// Admin RFID inventory. Stickers are read with the existing USB reader, which types
// one 24-character EPC followed by Enter (the same frame the gate reader window
// accepts, tools/rfid/scan-core.js). Assignment to new eligible registrations is
// automatic on the backend; physical issuance is confirmed here by Admin.

type InventoryStatus = 'available' | 'assigned' | 'issued' | 'lost' | 'damaged' | 'revoked';

interface Assignment {
  assignment_id: number;
  vehicle_id: number | null;
  assignment_status: string;
  assignment_source: string | null;
  assigned_at: string | null;
  issued_at: string | null;
  issued_by: string | null;
  unassigned_at: string | null;
  plate_number: string | null;
  user_code: string | null;
  user_type: string | null;
  user_name: string | null;
}

interface InventoryItem {
  history_count?: number;
  rfid_id: number;
  tag_uid: string;
  status: InventoryStatus;
  inventory_source: 'reader' | 'manual' | null;
  inventory_registered_at: string | null;
  registered_by: string | null;
  current: Assignment | null;
  history: Assignment[];
}

interface PendingVehicle { vehicle_id: number; plate_number: string; owner_name: string; user_code: string; user_type: string; rfid_requested_at: string | null }
interface InventoryResponse { data: InventoryItem[]; summary: Record<InventoryStatus | 'total' | 'pending_vehicles', number>; pending: PendingVehicle[]; meta?: ListMeta; pending_meta?: ListMeta }

const STATUS: Record<InventoryStatus, { label: string; variant: 'success' | 'warning' | 'danger' | 'info' | 'default' }> = {
  available: { label: 'Available', variant: 'default' },
  assigned: { label: 'Assigned · not issued', variant: 'warning' },
  issued: { label: 'Issued', variant: 'success' },
  lost: { label: 'Lost', variant: 'danger' },
  damaged: { label: 'Damaged', variant: 'danger' },
  revoked: { label: 'Revoked', variant: 'danger' },
};
const READER_FRAME = /^[A-F0-9]{24}$/;
const MANUAL_UID = /^[A-F0-9]{8,50}$/;
const normalize = (raw: string) => raw.replace(/[\s:-]+/g, '').toUpperCase();

function ErrorBox({ message }: { message: string }) {
  return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">{message}</div>;
}

function StickerUid({ uid }: { uid: string }) {
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState('');
  const prefix = uid.slice(0, -4).match(/.{1,4}/g)?.join(' ') ?? '';
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(uid); setCopied(true); setCopyError('');
    } catch { setCopyError('Select the full UID above to copy it.'); }
  }
  return <div className="rfid-identity">
    <code className="rfid-uid" aria-label={'Full RFID UID ' + uid}><span>{prefix}{prefix ? ' ' : ''}</span><strong>{uid.slice(-4)}</strong></code>
    <button type="button" className="rfid-copy" onClick={() => void copy()} aria-label={'Copy full UID ' + uid}>{copied ? <Check size={14}/> : <Copy size={14}/>} {copied ? 'Copied' : 'Copy UID'}</button>
    {copyError && <p role="status" className="text-xs text-amber-700">{copyError}</p>}
  </div>;
}

function Owner({ a }: { a: Assignment }) {
  return <div className="rfid-owner">
    <span className="rfid-plate"><Car size={14} aria-hidden="true"/>{a.plate_number ?? 'No plate'}</span>
    <p className="rfid-owner-name">{a.user_name || a.user_code || 'Owner not recorded'}</p>
    <p className="rfid-owner-meta">{a.user_type?.replace(/_/g, ' ')}{a.user_code ? ' · ' + a.user_code : ''}</p>
  </div>;
}

function InventoryHistory({ id }: { id: number }) {
  const [page, setPage] = useState(1), [data, setData] = useState<{ data: Assignment[]; meta?: ListMeta } | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setData(null); setError('');
    apiRequest<{ data: Assignment[]; meta?: ListMeta }>(listPath(`/api/rfid/inventory/${id}/history`, page), { signal: controller.signal }).then(r => {
      const meta = listMeta(r.meta, r.data.length);
      if (!controller.signal.aborted) { setData(r); if (page > meta.last_page) setPage(meta.last_page); }
    }).catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Unable to load assignment history.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, page, retry]);
  return <div className="w-full space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
    {loading && <p role="status">Loading assignment history…</p>}{error && <><ErrorBox message={error}/><Button variant="outline" onClick={() => setRetry(v => v + 1)}>Retry history</Button></>}
    {data && !data.data.length && <p>No assignment history retained.</p>}
    <ul className="space-y-2">{data?.data.map(h => <li key={h.assignment_id}><span className="font-mono font-semibold">{h.plate_number ?? '—'}</span> · {h.user_code} · {h.assignment_status} · assigned {formatCampusDateTime(h.assigned_at)}{h.issued_at ? ` · issued ${formatCampusDateTime(h.issued_at)} by ${h.issued_by ?? '—'}` : ''}{h.unassigned_at ? ` · ended ${formatCampusDateTime(h.unassigned_at)}` : ''}</li>)}</ul>
    <ListPager meta={data ? listMeta(data.meta, data.data.length) : null} busy={loading} onChange={setPage} label="assignments"/>
  </div>;
}

export default function RfidInventoryPanel() {
  const [data, setData] = useState<InventoryResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [listening, setListening] = useState(false);
  const [read, setRead] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [manualUid, setManualUid] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1), [pendingPage, setPendingPage] = useState(1), [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<InventoryItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<InventoryStatus | ''>('');
  const field = useRef<HTMLInputElement>(null);
  const seen = useRef(new Map<string, number>());

  const version = useTopicVersion(['vehicles']);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setLoadError('');
    const timer = setTimeout(() => {
      apiRequest<InventoryResponse>(listPath('/api/rfid/inventory', page, { search, ...(statusFilter ? { status: statusFilter } : {}), ...(pendingPage > 1 ? { pending_page: pendingPage } : {}) }), { signal: controller.signal }).then(r => {
        const meta = listMeta(r.meta, r.data.length), pending = listMeta(r.pending_meta, r.pending.length);
        if (!controller.signal.aborted) { setData(r); if (page > meta.last_page) setPage(meta.last_page); if (pendingPage > pending.last_page) setPendingPage(pending.last_page); }
      }).catch(e => { if (!controller.signal.aborted) setLoadError(e instanceof Error ? e.message : 'Unable to load the RFID inventory.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 300);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision, version, page, pendingPage, search, statusFilter]);

  function startScanning() {
    setError(''); setMessage(''); setRead(null); setListening(true);
    requestAnimationFrame(() => field.current?.focus());
  }

  function onReaderKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const tag = normalize(event.currentTarget.value);
    event.currentTarget.value = '';
    if (!READER_FRAME.test(tag)) { setError('Incomplete scan. Present one sticker so the reader sends its full 24-character EPC.'); return; }
    // A held sticker is read repeatedly; ignore the same EPC for 3 seconds after its last read.
    const now = performance.now(); const last = seen.current.get(tag); seen.current.set(tag, now);
    if (last !== undefined && now - last < 3000) return;
    setError('');
    setMessage('');
    setRead(tag);
  }

  async function register(uid: string, source: 'reader' | 'manual') {
    if (busy || loading) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await apiRequest<{ message: string }>('/api/rfid/inventory', { method: 'POST', body: { tag_uid: uid, source } });
      setMessage(r.message); setRead(null); setManualUid(''); setRevision(v => v + 1);
      if (source === 'reader') requestAnimationFrame(() => field.current?.focus());
    } catch (e) { setError(e instanceof Error ? e.message : 'The sticker was not registered.'); }
    finally { setBusy(false); }
  }

  async function issue(item: InventoryItem) {
    const a = item.current;
    if (!a || busy || loading || !window.confirm(`Confirm that sticker ${item.tag_uid} was physically handed to ${a.user_name || a.user_code} for ${a.plate_number}?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await apiRequest<{ message: string }>(`/api/rfid/inventory/${item.rfid_id}/issue`, { method: 'POST', body: { expected_assignment_id: a.assignment_id } });
      setMessage(r.message); setRevision(v => v + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'The hand-over was not recorded.'); }
    finally { setBusy(false); }
  }

  async function retire(item: InventoryItem, status: 'lost' | 'damaged') {
    if (busy || loading) return;
    const linked = item.current?.plate_number;
    if (!window.confirm(`Mark sticker ${item.tag_uid} as ${status}? Future scans of it will be denied.${linked ? ` Its assignment to ${linked} ends; the history is kept.` : ''}`)) return;
    const replace = !!linked && window.confirm(`Give ${linked} a replacement sticker from the inventory? Choose Cancel if the vehicle should not receive a new sticker.`);
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await apiRequest<{ message: string }>(`/api/rfid/inventory/${item.rfid_id}/retire`, { method: 'POST', body: { status, replace, expected_assignment_id: item.current?.assignment_id ?? null } });
      setMessage(r.message); setRevision(v => v + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'The sticker status was not changed.'); }
    finally { setBusy(false); }
  }

  const items = data?.data ?? [];
  const s = data?.summary;
  const known = read ? items.find(i => i.tag_uid === read) : undefined;
  const manualValue = normalize(manualUid);

  return (
    <div className="rfid-inventory space-y-6">
      <RfidAuditPanel/>
      <div className="rfid-section-heading"><div><p className="rfid-eyebrow">STICKER MANAGEMENT</p><h2>Inventory overview</h2></div><span className="rfid-total"><Package size={15}/>{s ? s.total + ' registered stickers' : 'Loading inventory…'}</span></div>
      <div className="rfid-summary grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <StatCard label="Available" value={s?.available ?? '—'} icon={<Package size={18} />} color="navy" sub="Ready for a new assignment" />
        <StatCard label="To hand over" value={s?.assigned ?? '—'} icon={<Link2 size={18} />} color="blue" sub="Assigned, awaiting collection" />
        <StatCard label="Issued" value={s?.issued ?? '—'} icon={<BadgeCheck size={18} />} color="green" sub="Hand-over confirmed" />
        <StatCard label="Inactive stickers" value={s ? s.lost + s.damaged + s.revoked : '—'} icon={<Ban size={18} />} color="red" sub="Lost, damaged or revoked" />
        <StatCard label="Waiting vehicles" value={s?.pending_vehicles ?? '—'} icon={<Clock size={18} />} color="blue" sub="approved, waiting for a sticker" />
      </div>

      <Card className="rfid-register p-5 sm:p-6 space-y-4">
        <div className="rfid-register-heading"><span className="rfid-scanner-icon"><ScanLine size={23}/></span><div><h3>Register a physical sticker</h3><p>Read one sticker, review its UID, then register it in PASS.</p></div><span className={'rfid-reader-state ' + (listening && !manual ? 'is-listening' : '')} role="status"><span/>{manual ? 'Manual entry' : listening ? 'Reader field active' : 'Ready to scan'}</span></div>
        <div className="rfid-workflow" aria-label="Sticker workflow"><span><b>1</b> Register sticker</span><ArrowRight size={14}/><span><b>2</b> Auto-assign vehicle</span><ArrowRight size={14}/><span><b>3</b> Confirm hand-over</span></div>
        {!manual && <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="rfid-inventory-scan" className="block text-sm font-medium text-slate-700 mb-1">Reader input</label>
              <input id="rfid-inventory-scan" ref={field} onKeyDown={onReaderKey} onFocus={() => setListening(true)} onBlur={() => setListening(false)}
                autoComplete="off" spellCheck={false} disabled={busy} aria-describedby="rfid-inventory-scan-help"
                placeholder={listening ? 'Listening… present one sticker' : 'Press Start scanning, then present a sticker'}
                className={`w-full min-h-11 rounded-lg border px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#080677] ${listening ? 'border-[#080677] bg-[#F4F7FB]' : 'border-slate-300'}`} />
            </div>
            <Button onClick={startScanning} disabled={busy}><ScanLine size={16} className="mr-2 inline" />{listening ? 'Listening…' : 'Start scanning'}</Button>
          </div>
          <p id="rfid-inventory-scan-help" className="text-xs text-slate-500">Keep only one sticker in range and pause the gate reader before scanning here. Scanning pauses when this field loses focus; repeated reads are ignored.</p>
          {read && <div className="rounded-xl border border-slate-200 p-4 space-y-3" aria-live="polite">
            <div><p className="text-xs uppercase tracking-wide text-slate-400">EPC read from the sticker</p><p className="mt-1 break-all font-mono text-lg font-bold text-[#080677]">{read}</p></div>
            {known ? <p className="text-sm text-red-600">Already in the inventory ({STATUS[known.status].label}). It was not changed.</p>
              : <div className="flex flex-wrap gap-2"><Button onClick={() => register(read, 'reader')} disabled={busy}>{busy ? 'Registering…' : 'Register sticker'}</Button><Button variant="outline" onClick={() => { setRead(null); field.current?.focus(); }} disabled={busy}>Discard</Button></div>}
          </div>}
        </div>}
        {manual && <div className="space-y-3">
          <Input label="Sticker UID (typed by hand)" value={manualUid} onChange={e => setManualUid(e.target.value)} maxLength={80} disabled={busy} placeholder="Hexadecimal UID exactly as read from the sticker" />
          <p className="text-xs text-amber-700">Only for a real sticker that cannot be read here. The record is marked as manually entered. Never enter an invented UID.</p>
          <Button onClick={() => register(manualValue, 'manual')} disabled={busy || !MANUAL_UID.test(manualValue)}>{busy ? 'Registering…' : 'Register typed UID'}</Button>
        </div>}
        <button type="button" className="rfid-manual-toggle" onClick={() => { setManual(m => !m); setRead(null); setError(''); }}>{manual ? 'Use the USB reader instead' : 'Reader unavailable? Enter a real UID by hand'}</button>
        {error && <ErrorBox message={error} />}
        {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      </Card>

      {!!data?.summary.pending_vehicles && <Card className="p-5 space-y-3">
        <div><h3 className="font-semibold text-[#080677]">Pending RFID Assignment</h3><p className="mt-1 text-sm text-slate-600">Approved new registrations with no sticker available. The next registered sticker goes to the earliest one automatically.</p></div>
        <Table columns={[
          { key: 'plate', label: 'Vehicle', render: (v: PendingVehicle) => <span className="font-mono font-bold text-[#080677]">{v.plate_number}</span> },
          { key: 'owner', label: 'Owner', render: (v: PendingVehicle) => <span className="text-sm">{v.owner_name || v.user_code} <span className="text-xs text-slate-400">· {v.user_type}</span></span> },
          { key: 'since', label: 'Registered', render: (v: PendingVehicle) => <span className="text-xs text-slate-500">{formatCampusDateTime(v.rfid_requested_at)}</span> },
        ]} data={data.pending} />
        <ListPager meta={listMeta(data.pending_meta, data.pending.length)} busy={busy || loading} onChange={setPendingPage} label="waiting vehicles"/>
      </Card>}

      <Card className="rfid-list">
        <div className="rfid-list-header">
          <div className="rfid-section-heading"><div><h2>Registered stickers</h2><p>Compare the highlighted UID endings to tell similar stickers apart.</p></div><span className="rfid-list-count" aria-live="polite">{loading ? 'Updating list…' : loadError ? 'Results unavailable' : data ? listMeta(data.meta, items.length).total + ' ' + (statusFilter ? STATUS[statusFilter].label.toLowerCase() : 'stickers') : 'Loading…'}</span></div>
          <SearchBar value={search} onChange={value => { setSearch(value.slice(0, 100)); setPage(1); setOpen(null); }} placeholder="Search full UID, plate number or owner…" />
          <div className="rfid-filters" role="group" aria-label="Filter stickers by status">
            {(['', 'available', 'assigned', 'issued', 'lost', 'damaged', 'revoked'] as const).map(status => <button key={status || 'all'} type="button" aria-pressed={statusFilter === status} onClick={() => { setStatusFilter(status); setPage(1); setOpen(null); }} className={'rfid-filter ' + (statusFilter === status ? 'is-active' : '')}>
              {status ? status === 'assigned' ? 'Awaiting hand-over' : STATUS[status].label : 'All stickers'}<span>{s ? status ? s[status] : s.total : '—'}</span>
            </button>)}
          </div>
        </div>
        {loadError && <div className="mx-5 mb-4 space-y-2"><ErrorBox message={loadError}/><Button variant="outline" onClick={() => setRevision(v => v + 1)}>Retry inventory</Button></div>}
        {loading ? <div className="rfid-loading" role="status"><span className="rfid-loading-line"/><span className="rfid-loading-line"/><span className="rfid-loading-line"/><p>Loading stickers…</p></div> : loadError ? null : data && !items.length ? (
          <div className="rfid-empty"><Package size={32}/><h3>{search.trim() || statusFilter ? 'No matching stickers' : 'Your inventory starts here'}</h3><p>{search.trim() || statusFilter ? 'Try another UID, plate, owner or status.' : 'Scan a physical sticker above to register it.'}</p>{(search || statusFilter) && <Button variant="outline" onClick={() => { setSearch(''); setStatusFilter(''); setPage(1); }}>Clear filters</Button>}</div>
        ) : data ? <Table columns={[
          { key: 'uid', label: 'RFID sticker', render: (i: InventoryItem) => <div><StickerUid key={i.tag_uid} uid={i.tag_uid}/><p className="rfid-source">{i.inventory_source === 'manual' ? 'Manually entered' : i.inventory_source === 'reader' ? 'USB reader' : 'Source not recorded'} · #{i.rfid_id}</p></div> },
          { key: 'status', label: 'Status', render: (i: InventoryItem) => <div className="rfid-status"><Badge variant={STATUS[i.status].variant}>{STATUS[i.status].label}</Badge><p>{i.status === 'assigned' ? 'Confirm hand-over before gate use' : i.status === 'issued' ? 'Subject to gate access checks' : i.status === 'available' ? 'Not assigned to a vehicle' : 'Unavailable for new entry'}</p></div> },
          { key: 'vehicle', label: 'Vehicle & owner', render: (i: InventoryItem) => i.current ? <Owner a={i.current}/> : <div className="rfid-unassigned"><Car size={17}/><span>No current assignment</span></div> },
          { key: 'activity', label: 'Sticker activity', render: (i: InventoryItem) => <div className="rfid-activity"><p><span>Registered</span>{formatCampusDateTime(i.inventory_registered_at)}</p>{i.registered_by && <small>By {i.registered_by}</small>}{i.current && <p><span>{i.current.issued_at ? 'Issued' : 'Assigned'}</span>{formatCampusDateTime(i.current.issued_at || i.current.assigned_at)}</p>}{i.current?.issued_by && <small>Issued by {i.current.issued_by}</small>}</div> },
          { key: 'actions', label: 'Actions', render: (i: InventoryItem) => <div className="rfid-actions">
            {i.status === 'assigned' && <Button size="sm" disabled={busy || loading} onClick={() => issue(i)}><BadgeCheck size={15}/>Confirm hand-over</Button>}
            {!!(i.history_count ?? i.history.length) && <button type="button" className="rfid-history-button" onClick={() => setOpen(i)}><History size={15}/>View history <span>{i.history_count ?? i.history.length}</span></button>}
            {['available', 'assigned', 'issued'].includes(i.status) && <div className="rfid-retire-actions"><button type="button" disabled={busy || loading} onClick={() => retire(i, 'lost')}><Ban size={13}/>Mark lost</button><button type="button" disabled={busy || loading} onClick={() => retire(i, 'damaged')}><AlertTriangle size={13}/>Damaged</button></div>}
          </div> },
        ]} data={items}/> : null}
        <ListPager meta={data && !loading && !loadError ? listMeta(data.meta, data.data.length) : null} busy={busy || loading} onChange={value => { setPage(value); setOpen(null); }} label="stickers"/>
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Sticker assignment history" size="lg">
        {open && <div className="space-y-5"><StickerUid uid={open.tag_uid}/><p className="text-sm text-slate-500">Previous assignments are retained for this sticker. Each record below is part of its history.</p><InventoryHistory key={open.rfid_id} id={open.rfid_id}/></div>}
      </Modal>
    </div>
  );
}
