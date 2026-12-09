import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Input, Modal, Select } from './ui';
import { apiRequest } from '../lib/apiClient';
import { staffBarrier } from '../lib/staffBarrier';

type Vehicle = { name: string | null; vehicle: string; plate: string; parked: boolean; restriction?: string | null; manual_target: string };
type Decision = { status: string; message: string; passage_id?: string; expires_at?: string };

export default function StaffManualPassage({ vehicle, onClose, onChange }: { vehicle: Vehicle; onClose: () => void; onChange: () => void }) {
  const enter = !vehicle.parked;
  const action = enter ? 'Entry' : 'Exit';
  const [reason, setReason] = useState('');
  const [justification, setJustification] = useState('');
  const [verified, setVerified] = useState(false);
  const [observed, setObserved] = useState(false);
  const [passage, setPassage] = useState<Decision | null>(null);
  const [result, setResult] = useState<Decision | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openRequested, setOpenRequested] = useState(false);
  const [expired, setExpired] = useState(false);
  const lock = useRef(false);
  const gate = useSyncExternalStore(staffBarrier.subscribe, staffBarrier.snapshot, staffBarrier.snapshot);
  const blocked = busy || expired || gate.busy || gate.pending || gate.reviewing;
  const detailsValid = verified && !!reason && (reason !== 'other' || justification.trim().length >= 5);

  useEffect(() => {
    setExpired(false);
    if (!passage?.expires_at) return;
    const expiry = Date.parse(passage.expires_at);
    if (!Number.isFinite(expiry)) return;
    if (expiry <= Date.now()) { setExpired(true); return; }
    const timer = setTimeout(() => setExpired(true), expiry - Date.now());
    return () => clearTimeout(timer);
  }, [passage]);

  async function submit() {
    if (lock.current || blocked || (passage ? !observed : !detailsValid)) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const decision = passage
        ? await apiRequest<Decision>(`/api/staff/manual-passages/${passage.passage_id}/confirm`, {
          method: 'POST', body: { passage_observed: true },
        })
        : await apiRequest<Decision>('/api/staff/manual-passages', {
          method: 'POST',
          body: {
            target: vehicle.manual_target,
            direction: enter ? 'in' : 'out',
            identity_verified: true,
            reason,
            ...(reason === 'other' ? { justification: justification.trim() } : {}),
          },
        });
      if (decision.status === 'prepared' && decision.passage_id) {
        setPassage(decision);
      } else {
        setPassage(null);
        setResult({ ...decision, passage_id: passage?.passage_id });
        onChange();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify the gate decision. Check the access records before retrying.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function openBarrier() {
    if (lock.current || blocked || openRequested || !result?.passage_id) return;
    lock.current = true;
    setBusy(true);
    setError('');
    let ticket: ReturnType<typeof staffBarrier.begin> | undefined;
    try {
      ticket = staffBarrier.begin();
      const command = await apiRequest<Decision & { barrier_status: string; barrier_command_id: number | null }>(`/api/staff/manual-passages/${result.passage_id}/open-barrier`, {
        method: 'POST', body: { open_barrier: true },
      });
      setOpenRequested(true);
      await staffBarrier.approved(ticket, { ...command, kind: 'parking', direction: enter ? 'entry' : 'exit' });
    } catch (err) {
      if (ticket) staffBarrier.failed(ticket, err);
      setError(err instanceof Error ? err.message : 'Unable to verify the OPEN request. Check the gate before retrying.');
    } finally {
      if (ticket) staffBarrier.finish(ticket);
      lock.current = false;
      setBusy(false);
    }
  }

  async function close() {
    if (lock.current) return;
    if (!passage) { onClose(); return; }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/staff/manual-passages/${passage.passage_id}/cancel`, { method: 'POST' });
      onChange();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel the passage. Check Access Records before another attempt.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <Modal open title={`Manual ${action}`} size="sm" onClose={() => void close()}>
    <div className="space-y-4">
      <div className="text-sm text-slate-600">
        {vehicle.name && <p className="font-semibold text-slate-800">{vehicle.name}</p>}
        <p>{vehicle.vehicle} <strong className="text-[#080677]">{vehicle.plate}</strong></p>
        <p className={vehicle.restriction ? 'mt-1 text-amber-800' : 'mt-1 text-emerald-700'}>{vehicle.restriction ? `Restricted: ${vehicle.restriction}` : 'Eligible'}</p>
      </div>
      {!result && !passage && <>
        <Select label="Manual access reason" required value={reason} onChange={event => setReason(event.target.value)} disabled={busy}>
          <option value="">Select a reason</option>
          <option value="scanner_unavailable">RFID scanner unavailable</option>
          <option value="scan_failure">RFID scan failure</option>
          <option value="other">Other authorized reason</option>
        </Select>
        {reason === 'other' && <Input label="Brief justification" required value={justification} maxLength={240}
          onChange={event => setJustification(event.target.value)} disabled={busy} />}
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={verified} disabled={busy} onChange={event => setVerified(event.target.checked)} />
          <span>I checked the person's authorized physical ID and matched the actual vehicle and plate.</span>
        </label>
      </>}
      {passage && <>
        <p role="status" className="text-sm text-slate-600">{expired ? "The passage authorization expired. Cancel and check the current vehicle status with the gate operator." : `${passage.message} If the gate is unavailable, cancel and follow the existing recovery procedure.`}</p>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={observed} disabled={busy || expired} onChange={event => setObserved(event.target.checked)} />
          <span>I observed this vehicle cross the {enter ? 'entrance' : 'exit'}.</span>
        </label>
      </>}
      {result && <p role="status" className={`rounded-lg border p-3 text-sm ${['granted', 'completed'].includes(result.status)
        ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>{result.message}</p>}
      {(openRequested || gate.pending || gate.reviewing) && <p role="status" className="text-sm text-amber-800">{gate.message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => void close()} disabled={busy}>{result ? 'Close' : 'Cancel'}</Button>
        {result?.passage_id && ['granted', 'completed'].includes(result.status) && <Button
          onClick={() => void openBarrier()} disabled={blocked || openRequested}>
          {busy ? 'Requesting open…' : openRequested ? 'Open requested' : 'Open boom barrier'}
        </Button>}
        {!result && <Button variant={enter ? 'success' : 'primary'} onClick={() => void submit()}
          disabled={blocked || (passage ? !observed : !detailsValid)}>
          {busy ? 'Checking\u2026' : passage ? `Confirm ${action}` : 'Check access'}
        </Button>}
      </div>
    </div>
  </Modal>;
}
