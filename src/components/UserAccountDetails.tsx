import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiBlob, apiRequest } from '../lib/apiClient';
import { formatCampusDate, formatCampusDateTime } from '../lib/datetime';
import { Badge, Button, statusBadge } from './ui';

type Authorization = { authorization_id: number; status: string; valid_from: string | null; valid_until: string | null; expired: boolean; remarks: string | null };
type Vehicle = {
  vehicle_id: number; plate_number: string; make: string | null; model: string | null; year_model: number | string | null; vehicle_type: string | null; color: string | null;
  identifiers: Record<string, string>; registration_status: string; authorization: Authorization | null; documents: { or: boolean; cr: boolean };
  rfid: { state: string; tag_uid: string | null; assigned_at: string | null }; parked_now: boolean;
};
export type UserAccountDetailsData = {
  id: string;
  institution: {
    full_name: string | null; email: string; user_type: string; category: string | null; id_number: string | null; lrn: string | null; department: string | null;
    program_or_position: string | null; year_level: string | null; strand: string | null; institution_status: string | null; account_status: string; archived_at: string | null; role: string | null;
  };
  license: { license_id: number; license_number: string | null; expiry_date: string | null; expired: boolean; status: string | null; license_status: string | null; has_file: boolean; restriction_codes?: string | null; review_notes?: string | null } | null;
  vehicles: Vehicle[];
};

const RFID_LABELS: Record<string, string> = { active: 'Active', not_assigned: 'Not assigned', to_hand_over: 'To hand over', suspended: 'Suspended', expired: 'Expired', revoked: 'Revoked', inactive: 'Inactive' };
const words = (value: string | null | undefined) => (value ? value.replace(/_/g, ' ') : '—');

function Field({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex justify-between gap-4 border-b border-slate-50 py-1.5 text-sm"><span className="text-slate-400">{label}</span><span className="text-right font-medium text-slate-700 break-words">{value || '—'}</span></div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-xl border border-slate-100 p-4"><h3 className="mb-2 font-semibold text-[#132A4A]">{title}</h3>{children}</section>;
}

/** One authorized file at a time, loaded on request and released when replaced or closed. */
function useFilePreview(key: string | number) {
  const [preview, setPreview] = useState<{ name: string; url: string; pdf: boolean } | null>(null);
  const [loading, setLoading] = useState(''), [error, setError] = useState('');
  const seq = useRef(0);
  useEffect(() => { seq.current++; setPreview(null); setError(''); setLoading(''); }, [key]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const open = async (name: string, url: string) => {
    if (preview?.name === name) { setPreview(null); return; }
    const mine = ++seq.current;
    setLoading(name); setError('');
    try {
      const blob = await apiBlob(url);
      if (mine === seq.current) setPreview({ name, url: URL.createObjectURL(blob), pdf: blob.type === 'application/pdf' });
    } catch (err) {
      if (mine === seq.current) setError(err instanceof Error ? err.message : 'Unable to open the file.');
    } finally {
      if (mine === seq.current) setLoading('');
    }
  };
  return { preview, loading, error, open };
}

function FilePreview({ state, name }: { state: ReturnType<typeof useFilePreview>; name: string }) {
  if (state.preview?.name !== name) return null;
  return state.preview.pdf
    ? <iframe src={state.preview.url} title={name} className="mt-2 h-96 w-full rounded-xl" />
    : <img src={state.preview.url} alt={name} className="mx-auto mt-2 max-h-[28rem] max-w-full rounded-xl" />;
}

export default function UserAccountDetails({ userId, refreshKey, onChanged, footer }: {
  userId: string; refreshKey?: number; onChanged: (message: string) => void; footer?: ReactNode;
}) {
  const [data, setData] = useState<UserAccountDetailsData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [action, setAction] = useState<{ kind: 'suspend' | 'lift' | 'archive' | 'restore'; vehicle: Vehicle } | null>(null);
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [actionError, setActionError] = useState('');
  const files = useFilePreview(userId);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    apiRequest<{ data: UserAccountDetailsData }>(`/api/admin/users/${encodeURIComponent(userId)}/details`)
      .then(result => { if (!cancelled) setData(result.data); })
      .catch(err => { if (!cancelled) { setData(null); setError(err instanceof Error ? err.message : 'Unable to load the account.'); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, refreshKey, reload]);

  const confirmAction = async () => {
    if (!action || busy) return;
    const archiving = action.kind === 'archive' || action.kind === 'restore';
    if (!archiving && !action.vehicle.authorization) return;
    if (action.kind !== 'lift' && reason.trim().length < 5) { setActionError('Enter a reason with at least five characters.'); return; }
    setBusy(true); setActionError('');
    try {
      // Archive / restore keeps the vehicle, its documents and history (the record-archive workflow, audit-logged).
      const result = archiving
        ? await apiRequest<{ message?: string }>(`/api/admin/record-archives/vehicles/${action.vehicle.vehicle_id}/${action.kind}`, { method: 'POST', body: { reason: reason.trim() } })
        : await apiRequest<{ message?: string }>(`/api/vehicles/authorizations/${action.vehicle.authorization!.authorization_id}/${action.kind === 'suspend' ? 'suspend' : 'lift-suspension'}`,
          { method: 'PATCH', body: action.kind === 'suspend' ? { reason: reason.trim() } : {} });
      onChanged(result.message || ({ suspend: 'Vehicle access suspended.', lift: 'Suspension lifted.', archive: 'Vehicle archived.', restore: 'Vehicle restored.' })[action.kind]);
      setAction(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'The action failed.');
    } finally {
      setBusy(false);
      setReload(v => v + 1);
    }
  };

  if (loading && !data) return <p className="py-8 text-center text-sm text-slate-500">Loading account…</p>;
  if (error) return <div role="alert" className="space-y-3 text-sm text-red-700"><p>{error}</p><Button size="sm" variant="outline" onClick={() => setReload(v => v + 1)}>Retry</Button></div>;
  if (!data) return null;
  const person = data.institution;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 border-b border-slate-100 pb-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB] text-xl font-bold text-white">{(person.full_name || person.email).charAt(0).toUpperCase()}</div>
        <div className="min-w-0">
          <p className="text-lg font-bold text-slate-800">{person.full_name || 'Unnamed user'}</p>
          <p className="break-all text-sm text-slate-500">{person.email}</p>
          <div className="mt-1 flex flex-wrap gap-1"><Badge variant={statusBadge(person.account_status)}>{person.account_status}</Badge>{person.archived_at && <Badge variant="default">archived</Badge>}</div>
        </div>
      </div>

      <Section title="Institutional details">
        <Field label="Category" value={person.category} />
        <Field label="ID number" value={person.id_number} />
        {person.lrn && <Field label="LRN" value={person.lrn} />}
        <Field label="Department" value={person.department} />
        <Field label="Program / Position" value={person.program_or_position} />
        {person.year_level && <Field label="Year / Grade level" value={person.year_level} />}
        {person.strand && <Field label="Strand" value={person.strand} />}
        <Field label="Institution status" value={<span className="capitalize">{words(person.institution_status)}</span>} />
        {person.archived_at && <Field label="Archived" value={formatCampusDateTime(person.archived_at)} />}
      </Section>

      {(data.license || data.vehicles.length > 0) && <Section title="Driver's license">
        {data.license ? <>
          <Field label="License number" value={data.license.license_number} />
          <Field label="Expiry" value={<>{data.license.expiry_date ? formatCampusDate(data.license.expiry_date) : '—'}{data.license.expired && <span className="ml-2"><Badge variant="danger">expired</Badge></span>}</>} />
          <Field label="Verification" value={<span className="capitalize">{words(data.license.status)}</span>} />
          {data.license.restriction_codes && <Field label="Restrictions" value={data.license.restriction_codes} />}
          {data.license.review_notes && <Field label="Correction note" value={data.license.review_notes} />}
          {data.license.has_file && <Button className="mt-2" size="sm" variant="outline" disabled={!!files.loading} onClick={() => void files.open('License', `/api/licenses/${data.license!.license_id}/file`)}>{files.loading === 'License' ? 'Loading…' : files.preview?.name === 'License' ? 'Hide license' : 'View license'}</Button>}
          <FilePreview state={files} name="License" />
        </> : <p className="text-sm text-slate-500">No license on file.</p>}
      </Section>}

      {data.vehicles.length === 0 ? <Section title="Vehicles"><p className="text-sm text-slate-500">No registered vehicles.</p></Section> : data.vehicles.map(vehicle => {
        const auth = vehicle.authorization;
        const title = [vehicle.plate_number, [vehicle.make, vehicle.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
        return (
          <Section key={vehicle.vehicle_id} title={title}>
            <div className="mb-2 flex flex-wrap gap-1">
              {vehicle.registration_status === 'archived' ? <Badge variant="default">archived</Badge> : auth && <Badge variant={statusBadge(auth.status)}>{auth.status}</Badge>}
              {auth?.expired && <Badge variant="danger">registration expired</Badge>}
              {vehicle.parked_now && <Badge variant="info">Currently Parked</Badge>}
            </div>
            <Field label="Type" value={<span className="capitalize">{vehicle.vehicle_type}</span>} />
            <Field label="Year / Color" value={[vehicle.year_model, vehicle.color].filter(Boolean).join(' · ')} />
            {Object.entries(vehicle.identifiers).map(([label, value]) => <Field key={label} label={label} value={value} />)}
            <Field label="Valid until" value={auth?.valid_until ? formatCampusDate(auth.valid_until) : '—'} />
            {auth?.remarks && <Field label="Restriction" value={auth.remarks} />}
            <Field label="RFID" value={<>{RFID_LABELS[vehicle.rfid.state] ?? words(vehicle.rfid.state)}{vehicle.rfid.tag_uid && <span className="ml-2 font-mono text-xs">{vehicle.rfid.tag_uid}</span>}</>} />
            <div className="mt-3 flex flex-wrap gap-2">
              {(['or', 'cr'] as const).filter(kind => vehicle.documents[kind]).map(kind => {
                const name = `${kind.toUpperCase()} · ${vehicle.plate_number}`;
                return <Button key={kind} size="sm" variant="outline" disabled={!!files.loading} onClick={() => void files.open(name, `/api/vehicles/${vehicle.vehicle_id}/documents/${kind}`)}>{files.loading === name ? 'Loading…' : files.preview?.name === name ? `Hide ${kind.toUpperCase()}` : `View ${kind.toUpperCase()}`}</Button>;
              })}
              {vehicle.registration_status !== 'archived' && auth?.status === 'approved' && <Button size="sm" variant="danger" onClick={() => { setAction({ kind: 'suspend', vehicle }); setReason(''); setActionError(''); }}>Suspend access</Button>}
              {vehicle.registration_status !== 'archived' && auth?.status === 'suspended' && <Button size="sm" variant="outline" onClick={() => { setAction({ kind: 'lift', vehicle }); setActionError(''); }}>Lift suspension</Button>}
              {!person.archived_at && <Button size="sm" variant="outline" onClick={() => { setAction({ kind: vehicle.registration_status === 'archived' ? 'restore' : 'archive', vehicle }); setReason(''); setActionError(''); }}>{vehicle.registration_status === 'archived' ? 'Restore vehicle' : 'Archive vehicle'}</Button>}
            </div>
            {(['or', 'cr'] as const).map(kind => <FilePreview key={kind} state={files} name={`${kind.toUpperCase()} · ${vehicle.plate_number}`} />)}
            {action?.vehicle.vehicle_id === vehicle.vehicle_id && (
              <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
                <p className="text-sm text-slate-700">{{
                  suspend: `Suspend campus access for ${vehicle.plate_number}? Its RFID stops opening the gate until the suspension is lifted.`,
                  lift: `Lift the suspension for ${vehicle.plate_number}?`,
                  archive: `Archive ${vehicle.plate_number}? Its RFID and passes are revoked; the record, documents and history are kept and it can be restored.`,
                  restore: `Restore ${vehicle.plate_number}? It returns as pending until the owner's registration passes a new check; a new RFID must be issued.`,
                }[action.kind]}</p>
                {action.kind !== 'lift' && <><label htmlFor={`suspend-reason-${vehicle.vehicle_id}`} className="block text-sm font-medium text-slate-700">Reason</label>
                  <textarea id={`suspend-reason-${vehicle.vehicle_id}`} className="w-full rounded-xl border border-slate-200 p-2 text-sm" rows={2} maxLength={255} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} /></>}
                {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setAction(null)}>Cancel</Button>
                  <Button size="sm" variant={action.kind === 'suspend' ? 'danger' : 'primary'} disabled={busy || (action.kind !== 'lift' && reason.trim().length < 5)} onClick={() => void confirmAction()}>{busy ? 'Processing…' : { suspend: 'Suspend', lift: 'Lift suspension', archive: 'Archive', restore: 'Restore' }[action.kind]}</Button>
                </div>
              </div>
            )}
          </Section>
        );
      })}
      {files.error && <p role="alert" className="text-sm text-red-700">{files.error}</p>}
      {footer}
    </div>
  );
}
