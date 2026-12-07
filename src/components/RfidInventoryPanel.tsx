import RfidAuditPanel from './RfidAuditPanel';
import React, { useEffect, useRef, useState } from 'react';
import { Card, Badge, Table, SearchBar, StatCard, Input, Button, Modal } from './ui';
import { ScanDialog, type RfidHolder } from './RfidHolderAssignment';
import '../styles/rfid-inventory.css';
import { apiRequest } from '../lib/apiClient';
import { useTopicVersion } from '../lib/liveSync';
import { formatCampusDateTime } from '../lib/datetime';
import ListPager from './ListPager';
import { listMeta, listPath, type ListMeta } from '../lib/listPage';
import { Package, Link2, BadgeCheck, Ban, ScanLine, Copy, Check, History, AlertTriangle } from 'lucide-react';
import { PAGE_SIZES } from './ListPager';
import { useSearchParams } from 'react-router-dom';

// Admin RFID inventory. Stickers are read with the existing USB reader, which types
// one 24-character EPC followed by Enter (the same frame the gate reader window
// accepts, tools/rfid/scan-core.js). Stickers are never assigned automatically:
// Admin assigns one by scanning it from To Hand Over (or RFID Credentials) → Assign RFID.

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

interface PendingVehicle { vehicle_id: number; plate_number: string; owner_name: string; user_code: string; user_type: string; rfid_requested_at: string | null; registered_at?: string | null }
interface InventoryResponse { data: InventoryItem[]; summary: Record<InventoryStatus | 'total' | 'pending_vehicles', number> & { to_hand_over?: number }; pending: PendingVehicle[]; meta?: ListMeta; pending_meta?: ListMeta }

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

type CardKind = 'available' | 'hand_over' | 'issued' | 'inactive';
const CARD_TITLE: Record<CardKind, string> = { available: 'Cards available', hand_over: 'To hand over', issued: 'Issued stickers', inactive: 'Inactive stickers' };
/** Old links (?card=assigned) open To Hand Over. */
const cardFromLink = (value: string | null): CardKind | null => value === 'assigned' ? 'hand_over' : value && value in CARD_TITLE ? value as CardKind : null;

/** A registered vehicle awaiting its physical sticker (To Hand Over). */
interface HandOverRow { vehicle_id: number; user_id: number; user_name: string | null; user_code: string; user_type: string; vehicle: string | null; vehicle_type: string | null; plate_number: string; action: 'assign' | 'confirm'; assignment_id: number | null; rfid_id: number | null; tag_uid: string | null }
const asHolder = (r: HandOverRow): RfidHolder => ({ user_id: r.user_id, full_name: r.user_name, user_type: r.user_type, category: null, id_number: r.user_code, account_status: 'active',
  vehicle_id: r.vehicle_id, plate_number: r.plate_number, vehicle: r.vehicle, vehicle_type: r.vehicle_type, rfid_status: 'not_assigned', tag_uid: null, assigned_at: null, can_assign: true, assign_blocker: null });

/** Floating list behind an Inventory summary card: searchable, paged, with the actions for that category. */
function InventoryCardList({ kind, onClose, onChanged }: { kind: CardKind; onClose: () => void; onChanged: () => void }) {
  const [search, setSearch] = useState(''), [page, setPage] = useState(1), [perPage, setPerPage] = useState<number>(PAGE_SIZES[0]);
  const [data, setData] = useState<{ data: (InventoryItem | HandOverRow)[]; meta?: ListMeta } | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [target, setTarget] = useState<HandOverRow | null>(null), [history, setHistory] = useState<InventoryItem | null>(null);
  const handOver = kind === 'hand_over';
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    const timer = setTimeout(() => {
      const url = handOver ? listPath('/api/rfid/inventory/hand-over', page, { search, per_page: perPage }) : listPath('/api/rfid/inventory', page, { status: kind, search, per_page: perPage });
      apiRequest<{ data: (InventoryItem | HandOverRow)[]; meta?: ListMeta }>(url, { signal: controller.signal })
        .then(r => { const meta = listMeta(r.meta, r.data.length); if (!controller.signal.aborted) { setData(r); if (page > meta.last_page) setPage(meta.last_page); } })
        .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Unable to load this list.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [kind, handOver, search, page, perPage, revision]);
  const changed = (text: string) => { setMessage(text); setRevision(v => v + 1); onChanged(); };
  async function post(path: string, body: Record<string, unknown>, question: string) {
    if (busy || !window.confirm(question)) return;
    setBusy(true); setError(''); setMessage('');
    try { const r = await apiRequest<{ message: string }>(path, { method: 'POST', body }); changed(r.message); }
    catch (e) { setError(e instanceof Error ? e.message : 'The sticker was not changed.'); }
    finally { setBusy(false); }
  }
  const confirmHandOver = (r: HandOverRow) => r.rfid_id ? post(`/api/rfid/inventory/${r.rfid_id}/issue`, { expected_assignment_id: r.assignment_id }, `Confirm that sticker ${r.tag_uid} was physically handed to ${r.user_name || r.user_code} for ${r.plate_number}?`) : undefined;
  // No automatic replacement: the vehicle becomes Not Assigned until Admin scans a new sticker.
  const retire = (i: InventoryItem, status: 'lost' | 'damaged') => post(`/api/rfid/inventory/${i.rfid_id}/retire`, { status, replace: false, expected_assignment_id: i.current?.assignment_id ?? null },
    `Mark sticker ${i.tag_uid} as ${status}? Future scans of it will be denied.${i.current?.plate_number ? ` Its assignment to ${i.current.plate_number} ends; the history is kept.` : ''}`);
  const person = (i: InventoryItem) => { const a = i.current ?? (kind === 'inactive' ? i.history[0] : null); return a ? (a.user_name || a.user_code) : null; };
  const rows = data?.data ?? [];
  // The existing scanning dialog replaces the list while it is open; the refreshed list returns afterwards.
  if (target) return <ScanDialog holder={asHolder(target)} onClose={() => setTarget(null)} onAssigned={text => { setTarget(null); changed(text); }} />;
  if (history) return <Modal open onClose={() => setHistory(null)} title="Sticker assignment history" size="lg">
    <div className="space-y-4"><StickerUid uid={history.tag_uid}/><InventoryHistory key={history.rfid_id} id={history.rfid_id}/><div className="flex justify-end"><Button variant="outline" onClick={() => setHistory(null)}>Back</Button></div></div>
  </Modal>;
  return <Modal open onClose={() => { if (!busy) onClose(); }} title={CARD_TITLE[kind]} size="lg">
    <div className="space-y-3">
      <SearchBar value={search} onChange={value => { setSearch(value.slice(0, 100)); setPage(1); }} placeholder={kind === 'available' ? 'Search UID…' : handOver ? 'Search name, vehicle or plate…' : 'Search name, plate or UID…'} />
      {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      {error && <ErrorBox message={error} />}
      {loading && !data ? <p role="status" className="py-8 text-center text-sm text-slate-500">Loading…</p>
        : !error && !rows.length ? <p className="py-8 text-center text-sm text-slate-500">{search.trim() ? 'No matching records.' : handOver ? 'No vehicles are waiting for an RFID sticker.' : 'No stickers in this category.'}</p>
        : handOver ? <div aria-busy={loading}><Table data={rows as HandOverRow[]} columns={[
            { key: 'name', label: 'User Name', render: (r: HandOverRow) => <span className="font-medium text-slate-700">{r.user_name || r.user_code}</span> },
            { key: 'vehicle', label: 'Vehicle', render: (r: HandOverRow) => r.vehicle || r.vehicle_type || '—' },
            { key: 'plate', label: 'Plate Number', render: (r: HandOverRow) => <span className="font-mono">{r.plate_number}</span> },
            { key: 'action', label: 'Action', render: (r: HandOverRow) => r.action === 'assign'
              ? <Button size="sm" disabled={busy} onClick={() => { setMessage(''); setTarget(r); }}><ScanLine size={15}/>Assign RFID</Button>
              : <Button size="sm" variant="outline" disabled={busy} onClick={() => void confirmHandOver(r)}><BadgeCheck size={15}/>Confirm hand-over</Button> },
          ]}/></div>
        : <ul className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-100" aria-busy={loading}>
          {(rows as InventoryItem[]).map(i => <li key={i.rfid_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
            {kind === 'available'
              ? <StickerUid key={i.tag_uid} uid={i.tag_uid}/>
              : <><span className="min-w-0"><span className="block font-medium text-slate-700">{person(i) ?? <span className="italic text-slate-400">No associated user</span>}</span>{(i.current ?? i.history[0])?.plate_number && <span className="font-mono text-xs text-slate-500">{(i.current ?? i.history[0])?.plate_number}</span>}</span>
                <span className="flex flex-wrap items-center gap-2"><span className="break-all font-mono text-xs text-slate-500">{i.tag_uid}</span>{kind === 'inactive' && <Badge variant={STATUS[i.status].variant}>{STATUS[i.status].label}</Badge>}</span></>}
            <span className="rfid-actions">
              {!!(i.history_count ?? i.history.length) && <button type="button" className="rfid-history-button" onClick={() => setHistory(i)}><History size={15}/>View history <span>{i.history_count ?? i.history.length}</span></button>}
              {(kind === 'available' || kind === 'issued') && <span className="rfid-retire-actions"><button type="button" disabled={busy || loading} onClick={() => void retire(i, 'lost')}><Ban size={13}/>Mark lost</button><button type="button" disabled={busy || loading} onClick={() => void retire(i, 'damaged')}><AlertTriangle size={13}/>Damaged</button></span>}
            </span>
          </li>)}
        </ul>}
      <ListPager meta={data ? listMeta(data.meta, rows.length) : null} busy={loading} onChange={setPage} label={handOver ? 'vehicles' : 'stickers'} perPage={perPage} onPerPage={size => { setPerPage(size); setPage(1); }} />
      <div className="flex justify-end"><Button variant="outline" disabled={busy} onClick={onClose}>Close</Button></div>
    </div>
  </Modal>;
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
  const [params, setParams] = useSearchParams();
  const [card, setCard] = useState<CardKind | null>(cardFromLink(params.get('card')));
  const closeCard = () => { setCard(null); if (params.has('card')) { params.delete('card'); setParams(params, { replace: true }); } };
  const field = useRef<HTMLInputElement>(null);
  const seen = useRef(new Map<string, number>());

  // Only the summary is loaded here; each card's list is loaded in its own modal.
  const version = useTopicVersion(['vehicles']);
  useEffect(() => {
    const controller = new AbortController(); setLoadError('');
    apiRequest<InventoryResponse>(listPath('/api/rfid/inventory', 1, { per_page: 1 }), { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setData(r); })
      .catch(e => { if (!controller.signal.aborted) setLoadError(e instanceof Error ? e.message : 'Unable to load the RFID inventory.'); });
    return () => controller.abort();
  }, [revision, version]);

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
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      // The server rejects a sticker that is already in the inventory.
      const r = await apiRequest<{ message: string }>('/api/rfid/inventory', { method: 'POST', body: { tag_uid: uid, source } });
      setMessage(r.message); setRead(null); setManualUid(''); setRevision(v => v + 1);
      if (source === 'reader') requestAnimationFrame(() => field.current?.focus());
    } catch (e) { setError(e instanceof Error ? e.message : 'The sticker was not registered.'); }
    finally { setBusy(false); }
  }

  const s = data?.summary;
  const manualValue = normalize(manualUid);

  return (
    <div className="rfid-inventory space-y-6">
      {/* Cards Available, Issued and Inactive Stickers count physical stickers; To Hand Over counts vehicles awaiting one. */}
      <div className="rfid-summary grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Cards Available" value={s?.available ?? '—'} icon={<Package size={18} />} color="navy" onClick={() => setCard('available')} />
        <StatCard label="To Hand Over" value={s ? s.to_hand_over ?? s.pending_vehicles : '—'} icon={<Link2 size={18} />} color="blue" onClick={() => setCard('hand_over')} />
        <StatCard label="Issued" value={s?.issued ?? '—'} icon={<BadgeCheck size={18} />} color="green" onClick={() => setCard('issued')} />
        <StatCard label="Inactive Stickers" value={s ? s.lost + s.damaged + s.revoked : '—'} icon={<Ban size={18} />} color="red" onClick={() => setCard('inactive')} />
      </div>
      {loadError && <div className="space-y-2"><ErrorBox message={loadError}/><Button variant="outline" onClick={() => setRevision(v => v + 1)}>Retry inventory</Button></div>}
      {card && <InventoryCardList kind={card} onClose={closeCard} onChanged={() => setRevision(v => v + 1)} />}

      <Card className="rfid-register p-5 sm:p-6 space-y-4">
        <div className="rfid-register-heading"><span className="rfid-scanner-icon"><ScanLine size={23}/></span><div><h3>Register a physical sticker</h3><p>Adds a new sticker to Cards Available. Assign it from To Hand Over.</p></div><span className={'rfid-reader-state ' + (listening && !manual ? 'is-listening' : '')} role="status"><span/>{manual ? 'Manual entry' : listening ? 'Reader field active' : 'Ready to scan'}</span></div>
        {!manual && <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="rfid-inventory-scan" className="block text-sm font-medium text-slate-700 mb-1">Reader input</label>
              <input id="rfid-inventory-scan" ref={field} onKeyDown={onReaderKey} onFocus={() => setListening(true)} onBlur={() => setListening(false)}
                autoComplete="off" spellCheck={false} disabled={busy} aria-describedby="rfid-inventory-scan-help"
                placeholder={listening ? 'Listening… present one sticker' : 'Press Start scanning, then present a sticker'}
                className={`w-full min-h-11 rounded-lg border px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#132A4A] ${listening ? 'border-[#132A4A] bg-[#F5F7FB]' : 'border-slate-300'}`} />
            </div>
            <Button onClick={startScanning} disabled={busy}><ScanLine size={16} className="mr-2 inline" />{listening ? 'Listening…' : 'Start scanning'}</Button>
          </div>
          <p id="rfid-inventory-scan-help" className="text-xs text-slate-500">Keep only one sticker in range and pause the gate reader before scanning here.</p>
          {read && <div className="rounded-xl border border-slate-200 p-4 space-y-3" aria-live="polite">
            <div><p className="text-xs uppercase tracking-wide text-slate-400">EPC read from the sticker</p><p className="mt-1 break-all font-mono text-lg font-bold text-[#132A4A]">{read}</p></div>
            <div className="flex flex-wrap gap-2"><Button onClick={() => register(read, 'reader')} disabled={busy}>{busy ? 'Registering…' : 'Register sticker'}</Button><Button variant="outline" onClick={() => { setRead(null); field.current?.focus(); }} disabled={busy}>Discard</Button></div>
          </div>}
        </div>}
        {manual && <div className="space-y-3">
          <Input label="Sticker UID (typed by hand)" value={manualUid} onChange={e => setManualUid(e.target.value)} maxLength={80} disabled={busy} placeholder="Hexadecimal UID exactly as read from the sticker" />
          <p className="text-xs text-amber-700">Only for a real sticker that cannot be read here. Never enter an invented UID.</p>
          <Button onClick={() => register(manualValue, 'manual')} disabled={busy || !MANUAL_UID.test(manualValue)}>{busy ? 'Registering…' : 'Register typed UID'}</Button>
        </div>}
        <button type="button" className="rfid-manual-toggle" onClick={() => { setManual(m => !m); setRead(null); setError(''); }}>{manual ? 'Use the USB reader instead' : 'Reader unavailable? Enter a real UID by hand'}</button>
        {error && <ErrorBox message={error} />}
        {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      </Card>
    </div>
  );
}
