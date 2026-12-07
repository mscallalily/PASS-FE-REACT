import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, Modal, SearchBar, Table, navigateTabs } from './ui';
import ListPager, { PAGE_SIZES } from './ListPager';
import { apiRequest, ApiError } from '../lib/apiClient';
import { listMeta, listPath, type ListMeta } from '../lib/listPage';
import { formatCampusDateTime } from '../lib/datetime';

/** Registered institutional users with or without an RFID sticker (Admin). Assignment only by scanning the physical sticker. */
export type RfidHolder = {
  user_id: number; full_name: string | null; user_type: string; category: string | null; id_number: string; account_status: string;
  vehicle_id: number | null; plate_number: string | null; vehicle: string | null; vehicle_type: string | null;
  rfid_status: 'assigned' | 'not_assigned'; tag_uid: string | null; assigned_at: string | null; can_assign: boolean; assign_blocker: string | null;
  assignment_id?: number | null; credential_status?: 'not_assigned' | 'issued' | 'to_hand_over';
};
const CREDENTIAL_STATUS: Record<string, [string, 'success' | 'warning' | 'default']> = { issued: ['Active', 'success'], to_hand_over: ['To Hand Over', 'warning'], not_assigned: ['Not Assigned', 'default'] };
type Filter = 'all' | 'assigned' | 'not_assigned';
type Session = { session_id: string; scan_token: string; expires_at: string };

const READER_FRAME = /^[A-F0-9]{24}$/;
const normalize = (raw: string) => raw.replace(/[\s:-]+/g, '').toUpperCase();
const TYPE_LABEL: Record<string, string> = { student: 'Student', faculty: 'Faculty', employee: 'Employee' };

export default function RfidHolderAssignment({ onAssigned }: { onAssigned: () => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1), [meta, setMeta] = useState<ListMeta | null>(null), [perPage, setPerPage] = useState<number>(PAGE_SIZES[0]);
  const [revoking, setRevoking] = useState<RfidHolder | null>(null);
  const [rows, setRows] = useState<RfidHolder[] | null>(null);
  const [summary, setSummary] = useState<Record<Filter, number>>({ all: 0, assigned: 0, not_assigned: 0 });
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<RfidHolder | null>(null);

  useEffect(() => {
    let cancelled = false; const controller = new AbortController(); setRows(null); setError('');
    const timer = setTimeout(() => {
      apiRequest<{ data: RfidHolder[]; meta?: ListMeta; summary: Record<Filter, number> }>(listPath('/api/rfid/holders', page, { search, filter, per_page: perPage }), { signal: controller.signal }).then(r => {
        if (cancelled) return; const m = listMeta(r.meta, r.data.length);
        setRows(r.data); setMeta(m); setSummary(r.summary); if (page > m.last_page) setPage(m.last_page);
      }).catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Unable to load users.'); });
    }, 300);
    return () => { cancelled = true; controller.abort(); clearTimeout(timer); };
  }, [filter, search, page, perPage, revision]);

  const tabs: [Filter, string][] = [['all', 'All'], ['assigned', 'Assigned'], ['not_assigned', 'Not Assigned']];
  return (
    <div className="border-b border-slate-100">
      <div className="px-5 pt-5 pb-3 space-y-3">
        <div className="pass-tabs flex flex-wrap gap-2" role="tablist" aria-label="RFID status" onKeyDown={navigateTabs}>
          {tabs.map(([key, label]) => <button key={key} type="button" role="tab" tabIndex={filter === key ? 0 : -1} aria-selected={filter === key} onClick={() => { setFilter(key); setPage(1); }}
            className={`min-h-9 rounded-lg px-3 text-sm font-medium ${filter === key ? 'bg-[#132A4A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{label} ({summary[key]})</button>)}
        </div>
        <SearchBar value={search} onChange={value => { setSearch(value.slice(0, 100)); setPage(1); }} placeholder="Search by name, ID number, plate, or RFID UID..." />
      </div>
      {message && <p role="status" className="mx-5 mb-3 text-sm text-green-700">{message}</p>}
      {error && <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {rows === null && !error ? <p className="py-10 text-center text-sm text-slate-400">Loading users...</p> : (
        <Table
          columns={[
            { key: 'uid', label: 'RFID UID', render: (r: RfidHolder) => r.tag_uid ? <span className="font-mono text-xs font-semibold text-[#132A4A] break-all">{r.tag_uid}</span> : <span className="text-slate-300">—</span> },
            { key: 'name', label: 'Assigned User', render: (r: RfidHolder) => <div><p>{r.full_name ?? '—'}</p><p className="text-xs text-slate-400">{TYPE_LABEL[r.user_type] ?? r.user_type}</p></div> },
            { key: 'vehicle', label: 'Vehicle', render: (r: RfidHolder) => r.vehicle_id ? <div><p className="font-mono">{r.plate_number}</p><p className="text-xs text-slate-400">{r.vehicle ?? r.vehicle_type ?? ''}</p></div> : <span className="text-slate-300 italic">No vehicle</span> },
            { key: 'status', label: 'Status', render: (r: RfidHolder) => { const [text, tone] = CREDENTIAL_STATUS[r.credential_status ?? (r.rfid_status === 'assigned' ? 'issued' : 'not_assigned')]; return <Badge variant={tone}>{text}</Badge>; } },
            { key: 'date', label: 'Assigned', render: (r: RfidHolder) => r.assigned_at ? formatCampusDateTime(r.assigned_at) : '—' },
            { key: 'action', label: 'Actions', render: (r: RfidHolder) => r.rfid_status === 'assigned'
              ? (r.assignment_id ? <Button size="sm" variant="danger" onClick={() => { setMessage(''); setRevoking(r); }}>Revoke</Button> : null)
              : r.can_assign
              ? <Button size="sm" onClick={() => { setMessage(''); setTarget(r); }}>Assign RFID</Button>
              : <span className="text-xs text-slate-400">{r.assign_blocker}</span> },
          ]}
          data={rows ?? []}
        />
      )}
      <ListPager meta={meta} busy={rows === null} onChange={setPage} label="users" perPage={perPage} onPerPage={size => { setPerPage(size); setPage(1); }}/>
      {revoking && <RevokeDialog holder={revoking} onClose={() => setRevoking(null)} onRevoked={text => { setRevoking(null); setMessage(text); setRevision(v => v + 1); onAssigned(); }}/>}
      {target && <ScanDialog holder={target} onClose={() => setTarget(null)} onAssigned={text => { setTarget(null); setMessage(text); setRevision(v => v + 1); onAssigned(); }}/>}
    </div>
  );
}

/** Scanning mode for one selected user/vehicle: only the next desk-reader scan, sent with this session's token, can assign. */
export function ScanDialog({ holder, onClose, onAssigned }: { holder: RfidHolder; onClose: () => void; onAssigned: (message: string) => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [state, setState] = useState<'starting' | 'waiting' | 'checking' | 'confirm_new' | 'expired' | 'failed'>('starting');
  const [error, setError] = useState(''), [pendingUid, setPendingUid] = useState('');
  const [remaining, setRemaining] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const seen = useRef(new Map<string, number>());
  const done = useRef(false);
  // One session per dialog: React StrictMode re-runs mount effects in development, which started (and audit-logged) two sessions.
  const starting = useRef<{ vehicle: number | null; request: Promise<Session> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (starting.current?.vehicle !== holder.vehicle_id) starting.current = { vehicle: holder.vehicle_id, request: apiRequest<Session>('/api/rfid/assignment-sessions', { method: 'POST', body: { vehicle_id: holder.vehicle_id } }) };
    starting.current!.request
      .then(s => { if (!cancelled) { setSession(s); setState('waiting'); setTimeout(() => field.current?.focus(), 0); } })
      .catch(e => { if (!cancelled) { setState('failed'); setError(e instanceof Error ? e.message : 'Scanning could not start.'); } });
    return () => { cancelled = true; };
  }, [holder.vehicle_id]);

  useEffect(() => {
    if (!session) return;
    const tick = () => { const left = Math.max(0, Math.round((Date.parse(session.expires_at) - Date.now()) / 1000)); setRemaining(left); if (left === 0) setState(s => s === 'waiting' || s === 'confirm_new' ? 'expired' : s); };
    tick(); const timer = setInterval(tick, 1000); return () => clearInterval(timer);
  }, [session]);

  async function close() {
    if (session && !done.current && state !== 'expired') {
      try { await apiRequest(`/api/rfid/assignment-sessions/${session.session_id}/cancel`, { method: 'POST' }); } catch { /* session expires on its own */ }
    }
    onClose();
  }

  async function submit(uid: string, registerIfNew = false) {
    if (!session) return;
    setState('checking'); setError('');
    try {
      const r = await apiRequest<{ message: string; tag_uid: string }>(`/api/rfid/assignment-sessions/${session.session_id}/scan`, { method: 'POST', body: { scan_token: session.scan_token, tag_uid: uid, register_if_new: registerIfNew } });
      done.current = true;
      onAssigned(`${r.message}: ${r.tag_uid} → ${holder.full_name ?? holder.id_number} (${holder.plate_number}).`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_in_inventory') { setPendingUid(uid); setState('confirm_new'); setError(e.message); return; }
      if (e instanceof ApiError && e.status === 410) { setState('expired'); setError(e.message); return; }
      setState('waiting'); setError(e instanceof Error ? e.message : 'The sticker could not be assigned.');
      setTimeout(() => field.current?.focus(), 0);
    }
  }

  function onReaderKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const uid = normalize(event.currentTarget.value); event.currentTarget.value = '';
    if (state !== 'waiting') return;
    if (!READER_FRAME.test(uid)) { setError('Incomplete scan. Present one sticker so the reader sends its full 24-character EPC.'); return; }
    // A held sticker is read repeatedly; ignore the same EPC for 3 seconds after its last read.
    const now = performance.now(); const last = seen.current.get(uid); seen.current.set(uid, now);
    if (last !== undefined && now - last < 3000) return;
    void submit(uid);
  }

  return (
    <Modal open onClose={() => { void close(); }} title="Assign RFID">
      <div className="space-y-4 p-6">
        <div className="rounded-xl border border-slate-200 p-4 text-sm">
          <p className="font-semibold text-[#132A4A]">{holder.full_name ?? '—'}</p>
          <p className="text-slate-500">{TYPE_LABEL[holder.user_type] ?? holder.user_type} · <span className="font-mono">{holder.id_number}</span></p>
          <p className="mt-1"><span className="font-mono">{holder.plate_number}</span>{holder.vehicle ? ` · ${holder.vehicle}` : ''}</p>
          <p className="mt-2 text-xs text-slate-500">Compare the person, vehicle and plate with this record before scanning.</p>
        </div>
        {state === 'starting' && <p role="status" className="text-sm text-slate-500">Starting scanning mode…</p>}
        {(state === 'waiting' || state === 'checking') && <div className="space-y-2">
          <label htmlFor="rfid-assign-scan" className="block text-sm font-medium text-slate-700">Waiting for RFID Scan</label>
          <input id="rfid-assign-scan" ref={field} onKeyDown={onReaderKey} onPaste={e => e.preventDefault()} autoComplete="off" spellCheck={false} disabled={state === 'checking'}
            placeholder={state === 'checking' ? 'Checking sticker…' : 'Present one RFID sticker to the desk reader'} aria-describedby="rfid-assign-help"
            className="w-full min-h-11 rounded-lg border border-[#132A4A] bg-[#F5F7FB] px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#132A4A]"/>
          <p id="rfid-assign-help" className="text-xs text-slate-500">Keep this field selected. The UID is read from the scanner; it cannot be typed. Scanning ends in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}.</p>
        </div>}
        {state === 'confirm_new' && <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <p>Sticker <span className="font-mono">{pendingUid}</span> is not in the RFID inventory.</p>
          <p className="text-xs text-slate-600">Register it into inventory and assign it to this vehicle only if it is a new, unused PASS sticker.</p>
          <div className="flex gap-2"><Button size="sm" onClick={() => void submit(pendingUid, true)}>Register and assign</Button><Button size="sm" variant="secondary" onClick={() => { setPendingUid(''); setError(''); setState('waiting'); setTimeout(() => field.current?.focus(), 0); }}>Scan another sticker</Button></div>
        </div>}
        {state === 'expired' && <p role="alert" className="text-sm text-red-700">Scanning time ended. No sticker was assigned. Close and select Assign RFID again.</p>}
        {error && state !== 'confirm_new' && state !== 'expired' && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end"><Button variant="secondary" onClick={() => { void close(); }}>{state === 'expired' || state === 'failed' ? 'Close' : 'Cancel'}</Button></div>
      </div>
    </Modal>
  );
}

/** Revokes the holder's active sticker after confirmation and a required reason (recorded in the audit log). */
function RevokeDialog({ holder, onClose, onRevoked }: { holder: RfidHolder; onClose: () => void; onRevoked: (message: string) => void }) {
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  async function revoke() {
    if (lock.current || reason.trim().length < 5 || !holder.assignment_id) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const r = await apiRequest<{ message: string }>(`/api/rfid/assignments/${holder.assignment_id}/revoke`, { method: 'PATCH', body: { reason: reason.trim() } });
      onRevoked(r.message);
    } catch (e) { setError(e instanceof Error ? e.message : 'Revocation failed.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Revoke RFID" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-slate-600"><span className="font-mono font-semibold text-[#132A4A]">{holder.tag_uid}</span> · {holder.full_name ?? holder.id_number} · <span className="font-mono">{holder.plate_number}</span></p>
        <p className="text-sm text-slate-600">Future entry scans will be denied. The sticker is not returned to Available.</p>
        <label htmlFor="rfid-revoke-reason" className="block text-sm font-medium text-slate-700">Reason</label>
        <textarea id="rfid-revoke-reason" rows={3} maxLength={500} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} className="w-full rounded-xl border border-slate-200 p-3 text-sm" />
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={busy || reason.trim().length < 5} onClick={() => void revoke()}>{busy ? 'Revoking…' : 'Revoke RFID'}</Button>
        </div>
      </div>
    </Modal>
  );
}
