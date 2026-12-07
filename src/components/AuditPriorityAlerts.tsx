import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { Badge, Button, Card, Modal, Table } from './ui';
import { formatCampusDateTime } from '../lib/datetime';
import { readable } from '../lib/recordPresentation';
import { campusDate } from '../lib/reportConfig';

type Note = { note: string; by: string | null; at: string };
type Alert = {
  key: string; rule: string; severity: 'critical' | 'high' | 'medium'; title: string; detail: string; source: string; record_id: string; occurred_at: string; count: number; user: string | null;
  review: null | { reviewed_by: number; reviewer: string | null; note: string; reviewed_at: string; notes: Note[] };
};
type Result = { data: Alert[]; summary: Record<Alert['severity'], number>; note: string };
const PAGE = 10;

/** Priority Review: events that need an administrator's check. Opening one never reviews it; Mark as reviewed needs no note. */
export default function AuditPriorityAlerts({ refreshKey }: { refreshKey: number }) {
  const [result, setResult] = useState<Result | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0), [reviewed, setReviewed] = useState(false), [page, setPage] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string | null>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(''), [message, setMessage] = useState('');
  useEffect(() => {
    const c = new AbortController(); setLoading(true); setError('');
    apiRequest<Result>('/api/admin/audit-alerts', { signal: c.signal }).then(r => { if (!c.signal.aborted) setResult(r); })
      .catch(e => { if (!c.signal.aborted) setError(e instanceof Error ? e.message : 'Priority review could not be loaded.'); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [refreshKey, revision]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setRevision(n => n + 1); }, 30000); return () => clearInterval(t); }, []);
  const selected = result?.data.find(a => a.key === selectedKey) ?? null;
  const open = (a: Alert) => { setSelectedKey(a.key); setNote(''); setActionError(''); setMessage(''); };
  const save = async () => {
    if (!selected || busy) return;
    setBusy(true); setActionError('');
    try {
      const r = await apiRequest<{ message: string }>('/api/admin/audit-alerts/' + selected.key + '/review', { method: 'POST', body: { note: note.trim() } });
      setMessage(r.message); setNote(''); setRevision(n => n + 1);
    } catch (e) { setActionError(e instanceof Error ? e.message : 'The review could not be saved.'); } finally { setBusy(false); }
  };
  const pending = result?.data.filter(a => !a.review) || [], handled = result?.data.filter(a => a.review) || [];
  const list = reviewed ? handled : pending;
  const last = Math.max(1, Math.ceil(list.length / PAGE)), current = Math.min(page, last);
  const rows = list.slice((current - 1) * PAGE, current * PAGE);
  const tab = (value: boolean, text: string, count: number) => <button type="button" aria-pressed={reviewed === value} onClick={() => { setReviewed(value); setPage(1); }} className={'min-h-11 rounded-lg px-3 text-sm ' + (reviewed === value ? 'bg-blue-50 font-semibold text-[#132A4A]' : 'text-slate-500 hover:bg-slate-50')}>{text} ({count})</button>;
  // Parking and record-change alerts link to the same records in Reports and Analytics, on the day they occurred.
  const related = (a: Alert) => {
    const category = { record_history: 'history', parking_transactions: 'transactions' }[a.source];
    const day = campusDate(new Date(a.occurred_at));
    return category ? '/app/reports?' + new URLSearchParams({ view: 'reports', category, search: a.record_id, date_from: day, date_to: day }) : null;
  };
  return <Card className="p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><div className="rounded-xl bg-slate-100 p-2 text-[#132A4A]"><ShieldCheck size={20} /></div><h2 className="font-semibold text-slate-900">Priority review</h2></div>
      <Button size="sm" variant="ghost" disabled={loading} onClick={() => setRevision(n => n + 1)}>Refresh</Button>
    </div>
    {loading && !result && <p role="status" className="mt-4 text-sm text-slate-500">Loading…</p>}
    {error ? <div role="alert" className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600"><p>Priority review is unavailable.</p><p className="mt-1 text-xs">{error}</p><Button size="sm" variant="outline" className="mt-3" onClick={() => setRevision(n => n + 1)}>Try again</Button></div> : result && <>
      <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Review status">{tab(false, 'Needs review', pending.length)}{tab(true, 'Reviewed', handled.length)}</div>
      {!list.length ? <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{reviewed ? 'Nothing reviewed yet.' : 'Nothing needs review.'}</p> : <div className="mt-3"><Table data={rows} columns={[
        { key: 'activity', label: 'Activity', render: (a: Alert) => <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-slate-800">{a.title}</span>{a.severity === 'critical' && <Badge variant="danger">Critical</Badge>}{a.count > 1 && <span className="text-xs text-slate-500">×{a.count}</span>}</div> },
        { key: 'user', label: 'User', render: (a: Alert) => <span className="text-slate-700">{a.user ?? '—'}</span> },
        { key: 'date', label: 'Date', render: (a: Alert) => <span className="whitespace-nowrap text-xs text-slate-600">{formatCampusDateTime(a.occurred_at)}</span> },
        { key: 'status', label: 'Status', render: (a: Alert) => <Badge variant={a.review ? 'default' : 'warning'}>{a.review ? 'Reviewed' : 'Needs review'}</Badge> },
        { key: 'action', label: 'Action', render: (a: Alert) => <button type="button" aria-label={'View ' + a.title} onClick={() => open(a)} className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-[#132A4A] hover:bg-blue-50">View</button> },
      ]} /></div>}
      {list.length > PAGE && <div className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-500"><span>Page {current} of {last}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={current >= last} onClick={() => setPage(current + 1)}>Next</Button></div></div>}
    </>}
    <Modal open={!!selectedKey} onClose={() => { if (!busy) setSelectedKey(null); }} title={selected?.title ?? 'Priority review'}>
      {selected ? <div className="space-y-4">
        <div className="flex flex-wrap gap-2"><Badge variant={selected.review ? 'default' : 'warning'}>{selected.review ? 'Reviewed' : 'Needs review'}</Badge><Badge variant={selected.severity === 'critical' ? 'danger' : 'warning'}>{readable(selected.severity)}</Badge></div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {[['User', selected.user ?? '—'], ['Date', formatCampusDateTime(selected.occurred_at)], ['Occurrences', String(selected.count)], ['Reference', readable(selected.source) + ' #' + selected.record_id]].map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 break-words text-slate-700">{v}</dd></div>)}
        </dl>
        <p className="text-sm leading-relaxed text-slate-600">{selected.detail}</p>
        {related(selected) && <Link className="inline-flex text-sm font-medium text-[#132A4A] underline" to={related(selected)!}>Open related records</Link>}
        {selected.review && <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <p>Reviewed by {selected.review.reviewer ?? 'an administrator'} · {formatCampusDateTime(selected.review.reviewed_at)}</p>
          {selected.review.notes.length > 0 && <ul className="mt-2 space-y-1">{selected.review.notes.map((n, i) => <li key={i}><span className="text-slate-800">{n.note}</span> <span className="text-xs text-slate-500">— {n.by ?? 'Administrator'}, {formatCampusDateTime(n.at)}</span></li>)}</ul>}
        </div>}
        <label className="block text-sm font-medium text-slate-700">{selected.review ? 'Add note' : 'Note (optional)'}<textarea value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2} disabled={busy} className="mt-2 w-full rounded-lg border border-slate-200 p-3" /></label>
        {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
        {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
        <div className="flex flex-wrap gap-3">
          {selected.review ? <Button disabled={busy || !note.trim()} onClick={save}>{busy ? 'Saving…' : 'Add note'}</Button> : <Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Mark as reviewed'}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => setSelectedKey(null)}>Close</Button>
        </div>
      </div> : <p className="text-sm text-slate-600">This alert is no longer current.</p>}
    </Modal>
  </Card>;
}
