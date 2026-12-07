import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Database, Download, RefreshCw, ShieldCheck, Upload, XCircle } from 'lucide-react';
import { Badge, Button, Card, Modal } from './ui';
import { apiBlob, apiRequest } from '../lib/apiClient';
import { formatCampusDateTime } from '../lib/datetime';

type Includes = Record<string, boolean>;
export type Backup = {
  id: string; created_at: string; created_by: string; database: string; database_identifier: string; schema_version: string; tables: number;
  history_triggers: number; record_history_rows: number; audit_log_rows: number; includes: Includes; size: number; sha256: string | null;
  status: string; origin: string; verified_at: string | null;
};
type Check = { key: string; label: string; ok: boolean; detail?: string; checks?: Check[]; conflicts?: { type: string; table: string; detail: string }[]; result?: { warnings?: string[] } };
type Restore = { in_browser: boolean; reason: string; command: string; guide: string };
type ImportResult = { ok: boolean; steps: Check[]; manifest: Partial<Backup> | null; restore: Restore };
type TriggerResult = { ok: boolean; issues: string[]; tables: number; triggers: number; guards: Record<'update' | 'delete', { exists: boolean; rejects: boolean | null }>; history: { total: number; last_at: string | null } | null };

const INCLUDES: [string, string][] = [
  ['pass_database', 'PASS database'], ['schema', 'Schema'], ['records', 'Records'], ['relationships', 'Relationships'], ['constraints', 'Constraints'],
  ['history_triggers', 'History triggers'], ['routines_and_events', 'Routines'], ['audit_logs', 'Audit logs'], ['record_history', 'Record history'],
  ['mock_sis_database', 'MOCK-SIS database'], ['uploaded_documents', 'Uploaded documents'],
];
const size = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const STATUS: Record<string, 'success' | 'warning' | 'danger' | 'default'> = { verified: 'success', validated: 'success', created: 'default', failed_verification: 'danger' };

function Steps({ steps }: { steps: Check[] }) {
  return <ol className="space-y-2">{steps.map(step => <li key={step.key} className="rounded-lg border border-slate-100 p-3 text-sm">
    <div className="flex items-start gap-2">{step.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" aria-label="Passed" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-label="Failed" />}
      <div className="min-w-0"><p className="font-medium text-slate-700">{step.label}</p>{step.detail && <p className="mt-0.5 break-words text-xs text-slate-500">{step.detail}</p>}
        {step.result?.warnings?.map(w => <p key={w} className="mt-0.5 text-xs text-amber-700">{w}</p>)}
        {!!step.conflicts?.length && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">{step.conflicts.map((c, i) => <li key={i}><span className="font-mono">{c.table}</span>: {c.detail}</li>)}</ul>}</div></div>
  </li>)}</ol>;
}

/** Settings → Data Backup and Recovery. Database backups only; report exports live in Reports and Analytics. */
export default function BackupRecovery() {
  const [rows, setRows] = useState<Backup[] | null>(null), [restore, setRestore] = useState<Restore | null>(null), [maxMb, setMaxMb] = useState(512);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [verify, setVerify] = useState<{ id: string; ok: boolean; checks: Check[] } | null>(null);
  const [imported, setImported] = useState<ImportResult | null>(null), [triggers, setTriggers] = useState<TriggerResult | null>(null);
  const [refresh, setRefresh] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false; setLoading(true); setError('');
    apiRequest<{ data: Backup[]; restore: Restore; max_upload_mb: number }>('/api/admin/backups')
      .then(r => { if (!cancelled) { setRows(r.data); setRestore(r.restore); setMaxMb(r.max_upload_mb); } })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Backups could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refresh]);

  async function run<T>(name: string, action: () => Promise<T>, after?: (result: T) => void) {
    if (busy) return;
    setBusy(name); setError(''); setMessage('');
    try { const result = await action(); after?.(result); } catch (e) { setError(e instanceof Error ? e.message : 'The action failed.'); } finally { setBusy(''); }
  }
  const create = () => run('create', () => apiRequest<{ message: string; data: Backup }>('/api/admin/backups', { method: 'POST' }), r => { setMessage(`${r.message} ${r.data.id}`); setRefresh(v => v + 1); });
  const download = (b: Backup) => run('download:' + b.id, () => apiBlob(`/api/admin/backups/${b.id}/download`), blob => {
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `${b.id}.sql.gz`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  const check = (b: Backup) => run('verify:' + b.id, () => apiRequest<{ ok: boolean; checks: Check[] }>(`/api/admin/backups/${b.id}/verify`, { method: 'POST' }), r => { setVerify({ id: b.id, ...r }); setRefresh(v => v + 1); });
  const checkTriggers = () => run('triggers', () => apiRequest<TriggerResult>('/api/admin/backups/trigger-check'), setTriggers);
  function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]; event.target.value = '';
    if (!chosen) return;
    if (!/\.sql\.gz$/i.test(chosen.name)) { setError('Choose a PASS backup file (.sql.gz).'); return; }
    if (chosen.size > maxMb * 1048576) { setError(`The backup may be at most ${maxMb} MB.`); return; }
    const form = new FormData(); form.append('file', chosen);
    void run('import', () => apiRequest<ImportResult>('/api/admin/backups/import', { method: 'POST', body: form }), r => { setImported(r); setRefresh(v => v + 1); });
  }

  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 break-words">{error}</div>}
    {message && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800 break-words">{message}</p>}
    <Card className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 font-semibold text-[#132A4A]"><Database size={18} />Database backups</h2>
          <p className="mt-1 text-sm text-slate-500">Full copies of the PASS database for recovery. Report exports are not backups.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!!busy} onClick={create}>{busy === 'create' ? <><RefreshCw size={15} className="animate-spin" />Creating…</> : <><Database size={15} />Create backup</>}</Button>
          <Button variant="outline" disabled={!!busy} onClick={() => file.current?.click()}><Upload size={15} />{busy === 'import' ? 'Validating…' : 'Import'}</Button>
          <input ref={file} type="file" accept=".gz,application/gzip" className="hidden" aria-label="Backup file" onChange={upload} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs" aria-label="What a backup includes">
        {INCLUDES.map(([key, label]) => { const included = !['mock_sis_database', 'uploaded_documents'].includes(key); return <span key={key} className={'rounded-md px-2 py-1 ' + (included ? 'bg-blue-50 text-[#132A4A]' : 'bg-slate-100 text-slate-500 line-through')}>{label}{included ? '' : ' (not included)'}</span>; })}
      </div>
      {loading && !rows ? <p role="status" className="py-6 text-center text-sm text-slate-500">Loading backups…</p>
        : !rows?.length ? <p className="py-6 text-center text-sm text-slate-500">No backups yet.</p>
        : <div className="overflow-x-auto" role="region" aria-label="Database backup records" tabIndex={0}><table className="pass-backup-table pass-responsive-table w-full text-sm"><thead><tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
          {['Created', 'Schema version', 'Database', 'Size', 'Checksum', 'Status', 'Actions'].map(h => <th scope="col" key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
          <tbody>{rows.map(b => <tr key={b.id} className="border-b border-slate-50 align-top">
            <td data-label="Created" className="px-3 py-2"><div className="pass-cell-value"><p>{formatCampusDateTime(b.created_at)}</p><p className="text-xs text-slate-500">{b.created_by}{b.origin === 'imported' ? ' · imported' : ''}</p></div></td>
            <td data-label="Schema version" className="px-3 py-2 font-mono text-xs break-all"><div className="pass-cell-value">{b.schema_version}</div></td>
            <td data-label="Database" className="px-3 py-2"><div className="pass-cell-value"><p>{b.database}</p><p className="font-mono text-xs text-slate-500">{b.database_identifier}</p></div></td>
            <td data-label="Size" className="px-3 py-2 whitespace-nowrap"><div className="pass-cell-value">{size(b.size)}</div></td>
            <td data-label="Checksum" className="px-3 py-2 font-mono text-xs" title={b.sha256 ?? ''}><div className="pass-cell-value">{b.sha256?.slice(0, 12)}…</div></td>
            <td data-label="Status" className="px-3 py-2"><div className="pass-cell-value"><Badge variant={STATUS[b.status] ?? 'default'}>{b.status.replace(/_/g, ' ')}</Badge></div></td>
            <td data-label="Actions" className="px-3 py-2"><div className="pass-cell-value flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => download(b)}><Download size={14} />Download<span className="sr-only"> {b.id}</span></Button>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => check(b)}><ShieldCheck size={14} />{busy === 'verify:' + b.id ? 'Verifying…' : 'Verify'}<span className="sr-only"> {b.id}</span></Button>
            </div></td>
          </tr>)}</tbody></table></div>}
    </Card>

    <Card className="p-4 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-[#132A4A]">History triggers</h2><p className="mt-1 text-sm text-slate-500">Checks that record history captures every current column, never sensitive ones, and cannot be edited or deleted.</p></div>
        <Button variant="outline" disabled={!!busy} onClick={checkTriggers}><ShieldCheck size={15} />{busy === 'triggers' ? 'Checking…' : 'Verify history triggers'}</Button>
      </div>
      {triggers && <div role="status" className={'rounded-lg p-3 text-sm ' + (triggers.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
        <p className="font-medium">{triggers.ok ? 'All history triggers are current and the append-only guards work.' : 'History trigger problems found.'}</p>
        <p className="mt-1 text-xs">{triggers.tables} tracked tables · {triggers.triggers} triggers · update {triggers.guards.update.rejects ? 'rejected' : 'NOT rejected'} · delete {triggers.guards.delete.rejects ? 'rejected' : 'NOT rejected'} · {triggers.history?.total ?? 0} history entries</p>
        {triggers.issues.map(i => <p key={i} className="mt-1 text-xs">{i}</p>)}
      </div>}
    </Card>

    {restore && <Card className="p-4 sm:p-6 text-sm text-slate-600 space-y-2">
      <h2 className="font-semibold text-[#132A4A]">Restore</h2>
      <p>{restore.reason}</p>
      <code className="block overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{restore.command} --confirm=&lt;backup-id&gt;</code>
      <p className="text-xs text-slate-500">Full procedure: {restore.guide} on the server.</p>
    </Card>}

    <Modal open={!!verify} onClose={() => setVerify(null)} title={verify?.ok ? 'Backup verified' : 'Verification failed'} size="lg">
      {verify && <Steps steps={verify.checks} />}
    </Modal>
    <Modal open={!!imported} onClose={() => setImported(null)} title={imported?.ok ? 'Backup validated' : 'Backup rejected'} size="xl">
      {imported && <div className="space-y-4">
        {imported.manifest && <dl className="grid gap-2 text-sm sm:grid-cols-2">{[['Backup', imported.manifest.id], ['Created', imported.manifest.created_at && formatCampusDateTime(imported.manifest.created_at)], ['Schema version', imported.manifest.schema_version],
          ['Database', `${imported.manifest.database} (${imported.manifest.database_identifier})`], ['Tables', imported.manifest.tables], ['History entries', imported.manifest.record_history_rows]].map(([k, v]) =>
          <div key={String(k)}><dt className="text-xs text-slate-500">{k}</dt><dd className="break-all text-slate-700">{v ?? '—'}</dd></div>)}</dl>}
        <Steps steps={imported.steps} />
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{imported.ok ? 'The current database was not changed. ' : ''}{imported.restore.reason}{imported.ok && <><br /><code className="mt-1 block break-all">{imported.restore.command} --confirm={imported.manifest?.id}</code></>}</p>
      </div>}
    </Modal>
  </div>;
}
