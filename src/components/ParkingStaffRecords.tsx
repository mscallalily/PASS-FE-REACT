import React, { useCallback, useEffect, useState } from 'react';
import ListPager from './ListPager';
import { Button, Modal, Table } from './ui';
import { apiRequest } from '../lib/apiClient';
import { formatCampusDateTime } from '../lib/datetime';
import { listMeta, listPath, type ListMeta } from '../lib/listPage';
import { useLiveLoad } from '../lib/liveSync';

export const STAFF_RECORD_TITLES = {
  entries: "Today's Entries",
  exits: "Today's Exits",
  denied: 'Denied Access',
  visitors: 'Active Visitors',
};

export type StaffRecordKind = keyof typeof STAFF_RECORD_TITLES;

type ParkingRecord = {
  id: number;
  name: string | null;
  make: string | null;
  model: string | null;
  vehicle_type: string | null;
  plate_number: string | null;
  occurred_at?: string;
  duration_seconds?: number | null;
  reason?: string | null;
  purpose?: string | null;
};
type Records = { data: ParkingRecord[]; meta: ListMeta };

function duration(seconds: number | null | undefined) {
  if (seconds == null) return '\u2014';
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export default function ParkingStaffRecords({ kind, onClose, onTotal }: { kind: StaffRecordKind; onClose: () => void; onTotal: (total: number) => void }) {
  const [page, setPage] = useState(1);
  return <Modal open onClose={onClose} title={STAFF_RECORD_TITLES[kind]} size="xl">
    <RecordsPage key={page} kind={kind} page={page} setPage={setPage} onTotal={onTotal} />
  </Modal>;
}

function RecordsPage({ kind, page, setPage, onTotal }: { kind: StaffRecordKind; page: number; setPage: (page: number) => void; onTotal: (total: number) => void }) {
  const [records, setRecords] = useState<Records | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const response = await apiRequest<Records>(listPath('/api/parking/dashboard/records', page, { kind }));
    return { data: response.data, meta: listMeta(response.meta) };
  }, [kind, page]);
  const refresh = useLiveLoad(load, ['parking', 'visitors'], result => { setRecords(result); onTotal(result.meta.total); }, setError, true);
  const lastPage = records?.meta.last_page;
  useEffect(() => {
    if (lastPage !== undefined && page > lastPage) setPage(lastPage);
  }, [lastPage, page, setPage]);

  const columns = [
    { key: 'name', label: kind === 'visitors' ? 'Visitor name' : 'User name', render: (row: ParkingRecord) => row.name ?? '\u2014' },
    { key: 'vehicle', label: 'Vehicle', render: (row: ParkingRecord) => [row.make, row.model].filter(Boolean).join(' ') || row.vehicle_type || '\u2014' },
    { key: 'plate_number', label: 'Plate number', render: (row: ParkingRecord) => row.plate_number ?? '\u2014' },
  ];
  if (kind === 'denied') columns.push({ key: 'reason', label: 'Denial reason', render: row => row.reason ?? '\u2014' });
  if (kind === 'visitors') columns.push({ key: 'purpose', label: 'Reason for visiting', render: row => row.purpose ?? '\u2014' });
  if (kind === 'entries' || kind === 'exits') columns.push({ key: 'occurred_at', label: kind === 'entries' ? 'Entry time' : 'Exit time', render: row => formatCampusDateTime(row.occurred_at) });
  if (kind === 'exits') columns.push({ key: 'duration', label: 'Duration of stay', render: row => duration(row.duration_seconds) });

  return <div className="space-y-3">
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {records ? 'Showing the last loaded records. ' : ''}{error}
      <Button size="sm" variant="outline" onClick={() => void refresh()} className="ml-2">Retry</Button>
    </div>}
    {!records && !error && <p role="status" className="py-6 text-center text-sm text-slate-500">Loading records\u2026</p>}
    {records && (records.data.length ? <Table columns={columns} data={records.data} /> : <p className="py-6 text-center text-sm text-slate-500">No matching records.</p>)}
    <ListPager meta={records?.meta ?? null} onChange={setPage} label="records" />
  </div>;
}
