import { staffBarrier, type GateTicket } from '../../lib/staffBarrier'; // PASS_STAFF_BARRIER_V1
import ListPager from '../../components/ListPager';
import { listPath, type ListMeta } from '../../lib/listPage';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Card, Badge, Button, Table, SearchBar, Modal,  Toast, Input, Select } from '../../components/ui';
import { apiRequest, ApiError } from '../../lib/apiClient';
import { useLiveLoad, useLiveSync } from '../../lib/liveSync';
import { formatCampusDateTime } from '../../lib/datetime';
import { QrCode, Plus, LogIn, LogOut, Ban, Clock, ShieldCheck, Car, User } from 'lucide-react';
import QrScanner from '../../components/QrScanner';

// Visitor registration, access requests and Visitor QR passes, from the
// visitors, visitor_requests and qr_passes tables. A pass exists only after a
// request is approved; entry and exit go through the real gate endpoints.


type PassStatus = 'active' | 'scheduled' | 'used' | 'expired' | 'revoked' | 'legacy';
type VisitStatus = 'pending' | 'expected' | 'active' | 'completed' | 'expired' | 'rejected' | 'cancelled' | 'revoked' | 'legacy';

interface Visit {
  request_id: number | null;
  visit_status: VisitStatus;
  same_day?: boolean;
  location: 'inside' | 'exited' | 'not_arrived';
  visitor_name: string | null;
  has_account: boolean;
  blacklisted: boolean;
  vehicle: string | null;
  vehicle_model?: string | null;
  document_status?: 'validated' | 'incomplete' | null;
  plate_number: string | null;
  purpose: string | null;
  valid_from: string | null;
  valid_until: string | null;
  review_remarks: string | null;
  driver: { name: string; license_reference: string | null; license_expiry: string | null; passenger_count: number } | null;
  revocable_pass_id: number | null;
}
interface Lookup {
  status: PassStatus;
  request_id: number | null;
  visitor_name: string | null;
  plate_number: string | null;
  vehicle_type: string | null;
  valid_from: string | null;
  valid_until: string | null;
  driver?: { name: string; license_reference: string | null; passenger_count: number } | null;
  entry_allowed: boolean;
  entry_problem: string | null;
  inside: { slot_code: string | null; entry_datetime: string | null } | null;
}

type ReviewAction = 'view' | 'approve' | 'reject';
type Notify = (message: string, type?: 'success' | 'error') => void;

const PASS_BADGE = { active: 'success', scheduled: 'info', used: 'default', expired: 'danger', revoked: 'danger', legacy: 'warning' } as const;
const PASS_LABEL = { active: 'Active', scheduled: 'Not valid yet', used: 'Used', expired: 'Expired', revoked: 'Revoked', legacy: 'Legacy' } as const;
const VISIT_BADGE = { pending: 'warning', expected: 'info', active: 'success', completed: 'default', expired: 'default', rejected: 'danger', cancelled: 'default', revoked: 'danger', legacy: 'warning' } as const;
const VISIT_LABEL = { pending: 'Pending', expected: 'Approved', active: 'Active', completed: 'Completed', expired: 'Expired', rejected: 'Rejected', cancelled: 'Cancelled', revoked: 'Revoked', legacy: 'Legacy' } as const;

function visitBadge(visit: Visit) {
  return <Badge variant={VISIT_BADGE[visit.visit_status]}>{VISIT_LABEL[visit.visit_status]}</Badge>;
}

const window_ = (from: string | null, until: string | null) => `${formatCampusDateTime(from)} – ${formatCampusDateTime(until)}`;

function ErrorBox({ message }: { message: string }) {
  return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">{message}</div>;
}

function Requests({ notify, reloadKey }: { notify: Notify; reloadKey: number }) {
  const [records, setRecords] = useState<{ data: Visit[]; meta: ListMeta } | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [review, setReview] = useState<{ row: Visit; action: ReviewAction } | null>(null);
  const [revoke, setRevoke] = useState<Visit | null>(null);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [documentsReviewed, setDocumentsReviewed] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (debounced === search.trim()) return;
    const timer = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [search, debounced]);

  const path = listPath('/api/visitors/operations', page, { search: debounced, status, per_page: 20 });
  const load = useCallback(() => apiRequest<{ data: Visit[]; meta: ListMeta }>(path), [path]);
  const refresh = useLiveLoad(load, ['visitors', 'parking'], response => {
    setRecords(response);
    if (page > response.meta.last_page) setPage(response.meta.last_page);
  }, setError, true);
  useEffect(() => { if (reloadKey) void refresh(); }, [reloadKey, refresh]);

  function begin(row: Visit, action: ReviewAction | 'revoke') {
    setRemarks(''); setActionError(''); setDocumentsReviewed(false);
    if (action === 'revoke') setRevoke(row);
    else setReview({ row, action });
  }

  async function submitAction() {
    if (lock.current) return;
    const approve = review?.action === 'approve';
    const id = review?.row.request_id ?? revoke?.revocable_pass_id;
    if (review?.action === 'view' || !id || (approve ? !documentsReviewed : !remarks.trim())) return;
    lock.current = true;
    setBusy(true); setActionError('');
    try {
      const result = await apiRequest<{ message: string }>(review
        ? `/api/visitors/requests/${id}/${review.action}` : `/api/visitors/passes/${id}/revoke`, {
        method: 'POST', body: review ? { remarks: remarks.trim() || null, documents_reviewed: documentsReviewed } : { reason: remarks.trim() },
      });
      setReview(null); setRevoke(null);
      notify(approve && !review?.row.has_account ? 'Request approved. Contact an administrator for pass delivery.' : result.message);
      void refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'The visit could not be updated.');
      if (err instanceof ApiError && err.status === 409) void refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <Card>
    <div className="p-5">
      <SearchBar value={search} onChange={value => setSearch(value.slice(0, 100))} placeholder="Search by visitor name or plate number">
        <Select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }} aria-label="Visit status">
          <option value="">All</option>
          {(['pending', 'expected', 'active', 'completed', 'rejected', 'expired'] as const).map(value =>
            <option key={value} value={value}>{VISIT_LABEL[value]}</option>)}
        </Select>
      </SearchBar>
    </div>
    {error && <div className="m-5" role="alert"><ErrorBox message={error} /><Button size="sm" variant="outline" className="mt-2" onClick={() => void refresh()}>Retry</Button></div>}
    {!records && !error && <p role="status" className="py-8 text-center text-sm text-slate-500">Loading visits\u2026</p>}
    {records && <Table data={records.data} columns={[
      { key: 'visitor', label: 'Visitor Name', render: (row: Visit) => <div><p>{row.visitor_name ?? '\u2014'}</p>{row.blacklisted && <Badge variant="danger">Blacklisted</Badge>}</div> },
      { key: 'purpose', label: 'Purpose of Visit' },
      { key: 'date', label: 'Visit Date and Arrival', render: (row: Visit) => <div>{window_(row.valid_from, row.valid_until)}{row.same_day && <div className="mt-1"><Badge variant="info">Same day</Badge></div>}</div> },
      { key: 'vehicle_model', label: 'Vehicle', render: (row: Visit) => row.vehicle_model ?? row.vehicle ?? '\u2014' },
      { key: 'plate', label: 'Plate Number', render: (row: Visit) => <span className="font-mono font-semibold text-[#080677]">{row.plate_number ?? '\u2014'}</span> },
      { key: 'driver', label: 'Driver', render: (row: Visit) => row.driver?.name ?? '\u2014' },
      { key: 'passengers', label: 'Passengers', render: (row: Visit) => row.driver ? row.driver.passenger_count : '\u2014' },
      { key: 'documents', label: 'Documents', render: (row: Visit) => row.document_status ? <Badge variant={row.document_status === 'validated' ? 'success' : 'warning'}>{row.document_status === 'validated' ? 'Validated' : 'Incomplete'}</Badge> : '\u2014' },
      { key: 'status', label: 'Status', render: (row: Visit) => <div>{visitBadge(row)}{row.review_remarks && ['rejected', 'revoked'].includes(row.visit_status) && <p className="mt-1 text-xs text-slate-600">{row.review_remarks}</p>}</div> },
      { key: 'actions', label: 'Actions', render: (row: Visit) => <div className="flex flex-wrap gap-2">
        {row.request_id && <Button size="sm" variant="outline" onClick={() => begin(row, 'view')}>View Details</Button>}
        {row.request_id && row.visit_status === 'pending' && <>
          <Button size="sm" variant="success" onClick={() => begin(row, 'approve')}>Approve</Button>
          <Button size="sm" variant="danger" onClick={() => begin(row, 'reject')}>Reject</Button>
        </>}
        {row.revocable_pass_id && <Button size="sm" variant="danger" onClick={() => begin(row, 'revoke')}>Revoke pass</Button>}
      </div> },
    ]} />}
    <ListPager meta={records?.meta ?? null} onChange={setPage} label="visits" />

    <Modal open={!!review} onClose={() => !busy && setReview(null)} title={review?.action === 'approve' ? 'Approve Visitor Request' : review?.action === 'reject' ? 'Reject Visitor Request' : 'Visitor Request Details'} size="xl">
      {review && review.row.request_id && <div className="min-w-0">
        <div className="min-w-0 space-y-4">
          {visitBadge(review.row)}
          <h3 className="text-lg font-semibold text-[#080677]">{review.row.visitor_name}</h3>
          <dl className="text-sm divide-y divide-slate-100">
            {[
              ['Vehicle', [review.row.plate_number, review.row.vehicle].filter(Boolean).join(' \u00b7 ')],
              ['Visit', window_(review.row.valid_from, review.row.valid_until)],
              ['Reason', review.row.purpose],
              ['Actual driver', review.row.driver?.name],
              ['License reference', review.row.driver?.license_reference],
              ['License expiry', review.row.driver?.license_expiry],
              ['Passengers excluding driver', review.row.driver?.passenger_count],
              ['Document validation', review.row.document_status && (review.row.document_status === 'validated' ? 'License, OR and CR validated' : 'Incomplete')],
              ['Entry / Exit', ({ inside: 'Inside', exited: 'Exited', not_arrived: 'No entry' })[review.row.location]],
            ].filter(([, value]) => value != null && value !== '').map(([label, value]) =>
              <div key={String(label)} className="flex justify-between gap-4 py-2.5">
                <dt className="text-slate-400">{label}</dt><dd className="text-right text-slate-700 break-words min-w-0">{value}</dd>
              </div>)}
          </dl>
          {review.row.review_remarks && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{review.row.review_remarks}</p>}
          {review.row.visit_status === 'pending' && review.action === 'view' && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <Button variant="danger" onClick={() => setReview({ ...review, action: 'reject' })}>Reject</Button>
            <Button variant="success" onClick={() => setReview({ ...review, action: 'approve' })}>Approve</Button>
          </div>}
          {review.row.visit_status === 'pending' && review.action !== 'view' && <>
            {review.action === 'approve' && <>
              {!review.row.has_account && <p className="text-sm text-slate-600">For visitors without a PASS account, contact an administrator for approved pass delivery.</p>}
              <label className="flex gap-3 items-start rounded-xl bg-blue-50 border border-blue-100 p-4 text-sm">
                <input type="checkbox" checked={documentsReviewed} onChange={event => setDocumentsReviewed(event.target.checked)} disabled={busy} className="mt-1" />
                <span>I reviewed the driver and vehicle details. Verify the physical license and plate when the driver arrives.</span>
              </label>
            </>}
            <Input label={review.action === 'reject' ? 'Reason for rejecting' : 'Remarks (optional)'} required={review.action === 'reject'} maxLength={255} value={remarks} onChange={e => setRemarks(e.target.value)} disabled={busy} />
            {actionError && <div role="alert"><ErrorBox message={actionError} /></div>}
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={() => { setReview(null); setDocumentsReviewed(false); setActionError(''); }} disabled={busy}>Cancel</Button>
              <Button variant={review.action === 'approve' ? 'success' : 'danger'} onClick={() => void submitAction()} disabled={busy || (review.action === 'approve' ? !documentsReviewed : !remarks.trim())}>
                {busy ? 'Saving\u2026' : review.action === 'approve' ? 'Approve & Issue Pass' : 'Reject Request'}
              </Button>
            </div>
          </>}
        </div>
      </div>}
    </Modal>
    <Modal open={!!revoke} onClose={() => !busy && setRevoke(null)} title="Revoke Visitor QR Pass" size="sm">
      {revoke && <div className="space-y-4">
        <p className="text-sm text-slate-600">{revoke.visitor_name} \u00b7 {revoke.plate_number}. Revocation blocks entry. A visitor already inside may still exit.</p>
        <Input label="Reason" required maxLength={255} value={remarks} onChange={event => setRemarks(event.target.value)} disabled={busy} />
        {actionError && <div role="alert"><ErrorBox message={actionError} /></div>}
        <div className="flex justify-end gap-3">
          <Button variant="outline" disabled={busy} onClick={() => setRevoke(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy || !remarks.trim()} onClick={() => void submitAction()}>Revoke pass</Button>
        </div>
      </div>}
    </Modal>
  </Card>;
}


export function Verification({ notify }: { notify: Notify }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Lookup | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gateResult, setGateResult] = useState<{ status: string; message: string; slot_code?: string | null } | null>(null);
  const checkedCode = useRef<string | null>(null);
  const lock = useRef(false);
  const gate = useSyncExternalStore(staffBarrier.subscribe, staffBarrier.snapshot, staffBarrier.snapshot);
  const blocked = busy || gate.busy || gate.pending || gate.reviewing;

  const checkCode = (value: string) => apiRequest<Lookup>('/api/visitors/passes/lookup', { method: 'POST', body: { code: value } });

  const lookup = async (value = code) => {
    if (lock.current || blocked || !value.trim()) return;
    const presented = value.trim();
    lock.current = true;
    setBusy(true); setError(''); setFound(null); setCode(''); setGateResult(null);
    checkedCode.current = null;
    try {
      const result = await checkCode(presented);
      setFound(result);
      if (result.entry_allowed || result.inside) checkedCode.current = presented;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The pass could not be checked.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const record = async (direction: 'entry' | 'exit') => {
    const presented = checkedCode.current;
    if (lock.current || blocked || !presented || !(direction === 'entry' ? found?.entry_allowed : found?.inside)) return;
    let gateTicket: GateTicket | null = null;
    lock.current = true;
    setBusy(true); setError('');
    try {
      gateTicket = staffBarrier.begin();
      const result = await apiRequest<{ status: string; message: string; slot_code?: string | null; barrier_receipt?: string | null; barrier_command_id?: number | null; barrier_status?: string }>(`/api/parking/${direction}`, { method: 'POST', body: { qr_pass_code: presented } });
      setGateResult(result);
      const outcome = await staffBarrier.approved(gateTicket, { kind: 'visitor', direction, status: result.status, barrier_receipt: result.barrier_receipt, barrier_command_id: result.barrier_command_id, barrier_status: result.barrier_status });
      notify([result.message, outcome?.message].filter(Boolean).join(' '), outcome && !outcome.opened && !outcome.queued && !outcome.disabled && !outcome.denied ? 'error' : ['granted', 'completed'].includes(result.status) ? 'success' : 'error');
      setFound(null);
      checkedCode.current = null;
      const updated = await checkCode(presented);
      setFound(updated);
      if (updated.entry_allowed || updated.inside) checkedCode.current = presented;
    } catch (err) {
      if (gateTicket) staffBarrier.failed(gateTicket, err);
      setError(err instanceof Error ? err.message : 'The gate request failed.');
    } finally {
      if (gateTicket) staffBarrier.finish(gateTicket);
      lock.current = false;
      setBusy(false);
    }
  };

  const clear = () => {
    checkedCode.current = null;
    setCode(''); setFound(null); setError(''); setGateResult(null);
  };
  const ok = found?.entry_allowed;

  return <div className="pass-verification">
    <Card className="pass-scan-card">
      <div className="pass-step-heading"><span><QrCode size={24} /></span><h2>Scan Visitor QR</h2></div>
      <QrScanner disabled={blocked} onScan={value => void lookup(value)} />
      <details className="rounded-lg border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-600">Enter a presented code</summary>
        <div className="mt-3 space-y-2">
          <Input label="Presented QR code" required type="password" autoComplete="off" value={code} onChange={event => { clear(); setCode(event.target.value); }}
            onKeyDown={event => { if (event.key === 'Enter') void lookup(); }} disabled={blocked} />
          <Button size="sm" onClick={() => void lookup()} disabled={blocked || !code.trim()}>Check pass</Button>
        </div>
      </details>
      {(found || error || gateResult) && <Button size="sm" variant="outline" disabled={blocked} onClick={clear}>Clear scan</Button>}
      {busy && <p role="status" className="text-sm text-slate-500">Checking pass\u2026</p>}
      {error && <div role="alert"><ErrorBox message={error} /></div>}
      {(gate.pending || gate.reviewing) && <p role="status" className="pass-gate-notice">{gate.message}</p>}
      <div className="pass-scan-guidance"><ShieldCheck size={18} /><p>Match the actual driver and vehicle plate before recording access.</p></div>
    </Card>
    <div className="pass-verification-details">
      {gateResult && <div role="status" className={'pass-gate-result ' + (['granted', 'completed'].includes(gateResult.status) ? 'is-success' : '')}>
        {gateResult.slot_code && gateResult.status === 'granted' && <strong>Slot {gateResult.slot_code}</strong>}<p>{gateResult.message}</p>
      </div>}
      {found ? <>
        <Card className="pass-identity-card">
          <div className={'pass-access-result ' + (ok ? 'is-valid' : found.inside ? 'is-inside' : 'is-denied')}>
            {ok ? <ShieldCheck size={28} /> : found.inside ? <Car size={28} /> : <Ban size={28} />}
            <div><h2>{ok ? 'Valid for entry' : found.inside ? 'Vehicle is inside' : 'Not valid for entry'}</h2>{!found.inside && found.entry_problem && <p>{found.entry_problem}</p>}</div>
          </div>
          <div className="pass-identity-body">
            <div className="pass-identity-main"><div><p className="pass-large-plate">{found.plate_number || 'Plate unavailable'}</p><p className="text-sm text-slate-500">{found.vehicle_type || 'Visitor vehicle'}</p></div><Badge variant={PASS_BADGE[found.status]}>{PASS_LABEL[found.status]}</Badge></div>
            <div className="pass-driver-heading"><User size={20} /><div><p className="text-xs text-slate-500">Actual driver</p><h3>{found.driver?.name || found.visitor_name || 'Not recorded'}</h3></div></div>
            <div className="pass-visit-facts">
              <div><span>Visit window</span><strong>{window_(found.valid_from, found.valid_until)}</strong></div>
              <div><span>License reference</span><strong>{found.driver?.license_reference || '\u2014'}</strong></div>
            </div>
            {found.inside && <p className="pass-inside-note"><Clock size={16} />Slot {found.inside.slot_code || '\u2014'} \u00b7 Entered {formatCampusDateTime(found.inside.entry_datetime)}</p>}
            <div className="pass-record-actions">
              <Button variant="success" onClick={() => void record('entry')} disabled={blocked || !ok}><LogIn size={18} />Record Entry</Button>
              <Button onClick={() => void record('exit')} disabled={blocked || !found.inside}><LogOut size={18} />Record Exit</Button>
            </div>
          </div>
        </Card>
      </> : <Card className="p-5 text-sm text-slate-500">Scan the QR presented by the visitor. Recording entry or exit requires confirmation.</Card>}
    </div>
  </div>;
}


export default function VisitorQR() {
  const [params, setParams] = useSearchParams();
  const scanning = params.get('scan') === '1';
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { refreshNow } = useLiveSync();

  const notify: Notify = (message, type = 'success') => {
    refreshNow();
    setReloadKey(value => value + 1);
    setToast({ message, type });
  };
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.type === 'error' ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  return <div className="animate-fadein space-y-5">
    {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    <PageHeader title="Visitor QR Access" backToDashboard action={<div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setParams(current => {
        const next = new URLSearchParams(current);
        if (scanning) next.delete('scan');
        else next.set('scan', '1');
        return next;
      })}><QrCode size={16} />{scanning ? 'Close scanner' : 'Scan Visitor QR'}</Button>
      <Button onClick={() => setShowWalkIn(true)}><Plus size={16} />Walk-in Visitor</Button>
    </div>} />
    {scanning && <Verification notify={notify} />}
    <Requests notify={notify} reloadKey={reloadKey} />
    <Modal open={showWalkIn} onClose={() => setShowWalkIn(false)} title="Walk-in Visitor" size="sm">
      <p className="text-sm text-slate-600">Ask the visitor to sign in or register on their own device, then open New Visit Request and select today.</p>
      <a className="mt-3 block break-all text-sm font-medium text-[#2563EB] underline" href="/guest" target="_blank" rel="noopener noreferrer">{window.location.origin}/guest</a>
      <div className="mt-4 flex justify-end"><Button variant="outline" onClick={() => setShowWalkIn(false)}>Close</Button></div>
    </Modal>
  </div>;
}
