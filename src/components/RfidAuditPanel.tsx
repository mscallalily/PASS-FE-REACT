import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/apiClient';
import { formatCampusDateTime } from '../lib/datetime';

type Report = { checked_at: string; read_only: boolean; truncated: boolean; note: string; summary: { tag_records: number; inventory_records: number; active_assignments: number; issue_groups: number }; issues: { code: string; message: string; tag_ids?: number[]; assignment_ids?: number[]; rfid_id?: number; vehicle_id?: number; assignment_id?: number; uids?: string[] }[] };

export default function RfidAuditPanel() {
  const { user } = useAuth();
  const scope = String(user?.id ?? '') + '|' + user?.role;
  const current = useRef(scope); current.current = scope;
  const request = useRef<AbortController | null>(null);
  const [report, setReport] = useState<{ scope: string; data: Report } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { setReport(null); setBusy(false); setError(''); return () => request.current?.abort(); }, [scope]);
  const run = async () => {
    if (busy || user?.role !== 'admin') return;
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ data: Report }>('/api/rfid/inventory/audit', { signal: controller.signal });
      if (!controller.signal.aborted && current.current === scope) setReport({ scope, data: result.data });
    } catch (e) {
      if (!controller.signal.aborted && current.current === scope) setError(e instanceof Error ? e.message : 'Could not check the records.');
    } finally { if (!controller.signal.aborted && current.current === scope) setBusy(false); }
  };
  if (user?.role !== 'admin') return null;
  const data = report?.scope === scope ? report.data : null;
  return <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4" aria-label="RFID consistency check">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-blue-950">RFID record check</h3><p className="text-sm text-slate-600">Check complete UIDs and active assignments. Records and history are preserved.</p></div><button type="button" disabled={busy} onClick={() => void run()} className="rounded-lg border border-blue-800 px-3 py-2 text-sm font-semibold text-blue-900 disabled:opacity-50">{busy ? 'Checking records…' : 'Check RFID records'}</button></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {data && <div className="space-y-2 text-sm"><p>Checked {formatCampusDateTime(data.checked_at)} · {data.summary.tag_records} tags · {data.summary.inventory_records} inventory stickers · {data.summary.active_assignments} active assignments</p><p className="font-semibold">{data.summary.issue_groups ? `${data.summary.issue_groups} issue group(s) need administrator review.` : 'No consistency issues detected in this audit.'}</p>
      {data.issues.map((issue, index) => <div key={issue.code + index} className="rounded-lg bg-amber-50 p-3"><p>{issue.message}</p><p className="text-xs">{issue.tag_ids?.length ? 'Tags #' + issue.tag_ids.join(', #') : issue.rfid_id ? 'Tag #' + issue.rfid_id : ''}{issue.vehicle_id ? ' · Vehicle #' + issue.vehicle_id : ''}{issue.assignment_id ? ' · Assignment #' + issue.assignment_id : ''}{issue.assignment_ids?.length ? ' · Assignments #' + issue.assignment_ids.join(', #') : ''}</p>{issue.uids?.map(uid => <p key={uid} className="break-all font-mono text-xs">{uid}</p>)}</div>)}
      {data.truncated && <p>Showing the first 100 issue groups. The server audit command provides the same bounded report for staff review.</p>}<p className="text-xs text-slate-500">{data.note}</p>
    </div>}
  </section>;
}
