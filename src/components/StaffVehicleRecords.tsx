import React, { useCallback, useEffect, useState } from 'react';
import StaffManualPassage from './StaffManualPassage';
import ListPager from './ListPager';
import { Badge, Button, Card, Modal, SearchBar, Select, Table } from './ui';
import { apiRequest } from '../lib/apiClient';
import { formatCampusDate, formatCampusDateTime } from '../lib/datetime';
import { listMeta, listPath, type ListMeta } from '../lib/listPage';
import { useLiveLoad, useLiveSync } from '../lib/liveSync';

type Vehicle = { name: string | null; vehicle: string; plate: string; parked: boolean; restriction: string | null; manual_target: string };
/** One user with all of their registered vehicles (the list is grouped by user). */
type Owner = { name: string | null; vehicles: Vehicle[] };
type Method = 'rfid' | 'qr' | 'manual';
type HistoryRow = {
  kind: 'session' | 'denied';
  date: string;
  plate: string;
  entry_at: string | null;
  exit_at: string | null;
  parked: boolean;
  direction: 'in' | 'out' | null;
  entry_method: Method | null;
  exit_method: Method | null;
  reason: string | null;
  duration_seconds: number | null;
};
type Page<T> = { data: T[]; meta: ListMeta };
const methodName = { rfid: 'RFID', qr: 'Visitor QR', manual: 'Staff override' };
const time = (value: string | null) => formatCampusDateTime(value, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

function duration(seconds: number | null) {
  if (seconds === null) return '\u2014';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return [hours && `${hours}h`, minutes && `${minutes}m`, `${seconds % 60}s`].filter(Boolean).join(' ');
}

function useRecords<T>(endpoint: string, page: number, filters: { [key: string]: string }) {
  const url = listPath(endpoint, page, { ...filters, per_page: 10 });
  const [records, setRecords] = useState<Page<T> | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const result = await apiRequest<Page<T>>(url);
    return { data: result.data, meta: listMeta(result.meta) };
  }, [url]);
  const retry = useLiveLoad(load, ['parking', 'vehicles', 'registration'], setRecords, setError, true);
  return { records, error, retry };
}

function RecordStatus({ error, loading, retry }: { error: string; loading: boolean; retry: () => void }) {
  if (error) return <div role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
    {error} <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
  </div>;
  return loading ? <p role="status" className="py-10 text-center text-sm text-slate-500">Loading records\u2026</p> : null;
}

export default function StaffVehicleRecords() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ search: '', status: '' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Vehicle | null>(null);
  const [manual, setManual] = useState<Vehicle | null>(null);
  const [revision, setRevision] = useState(0);
  const { refreshNow } = useLiveSync();

  useEffect(() => {
    if (filters.search === search.trim()) return;
    const timer = setTimeout(() => {
      setFilters(current => ({ ...current, search: search.trim() }));
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [filters.search, search]);

  return <>
    <Card>
      <div className="p-5">
        <SearchBar value={search} onChange={value => setSearch(value.slice(0, 100))} placeholder="Search by user name or plate number">
          <Select aria-label="Parking status" value={filters.status} onChange={event => {
            setFilters(current => ({ ...current, status: event.target.value }));
            setPage(1);
          }}>
            <option value="">All</option><option value="inside">Inside</option><option value="outside">Outside</option>
          </Select>
        </SearchBar>
      </div>
      <VehiclePage key={JSON.stringify([filters, page])} filters={filters} page={page} setPage={setPage} openHistory={setSelected} openManual={setManual} revision={revision} />
    </Card>
    {manual && <StaffManualPassage key={manual.plate} vehicle={manual} onClose={() => setManual(null)}
      onChange={() => { setRevision(value => value + 1); refreshNow(); }} />}
    {selected && <VehicleHistory key={selected.plate} vehicle={selected} onClose={() => setSelected(null)} />}
  </>;
}

function VehiclePage({ filters, page, setPage, openHistory, openManual, revision }: {
  filters: { search: string; status: string };
  page: number;
  setPage: (page: number) => void;
  openHistory: (vehicle: Vehicle) => void;
  openManual: (vehicle: Vehicle) => void;
  revision: number;
}) {
  const { records, error, retry } = useRecords<Owner>('/api/staff/access-records/vehicles', page, { ...filters, group: 'owner' });
  const [choices, setChoices] = useState<Record<string, string>>({});
  const keyOf = (row: Owner) => row.vehicles.map(v => v.plate).join('|');
  // A vehicle already inside is the only one that can be handled (Manual Exit); one vehicle is chosen automatically;
  // with several vehicles outside, staff must pick the one actually presented.
  const chosen = (row: Owner): Vehicle | null => row.vehicles.find(v => v.parked)
    ?? (row.vehicles.length === 1 ? row.vehicles[0] : row.vehicles.find(v => v.plate === choices[keyOf(row)]) ?? null);
  useEffect(() => { if (revision) void retry(); }, [revision, retry]);
  const lastPage = records?.meta.last_page;
  useEffect(() => {
    if (lastPage !== undefined && page > lastPage) setPage(lastPage);
  }, [lastPage, page, setPage]);

  return <>
    <RecordStatus error={error} loading={!records} retry={retry} />
    {records && <Table data={records.data} columns={[
      { key: 'name', label: 'User Name', render: (row: Owner) => row.name || '\u2014' },
      { key: 'vehicle', label: 'Vehicle', render: (row: Owner) => chosen(row)?.vehicle ?? <span className="text-slate-500">{row.vehicles.length} vehicles</span> },
      { key: 'plate', label: 'Plate Number', render: (row: Owner) => {
        const inside = row.vehicles.find(v => v.parked);
        if (row.vehicles.length === 1 || inside) return <span className="font-mono font-semibold text-[#080677]">{(inside ?? row.vehicles[0]).plate}</span>;
        return <Select aria-label={`Vehicle presented by ${row.name ?? 'this user'}`} value={choices[keyOf(row)] ?? ''} className="min-w-[13rem] font-mono"
          onChange={event => setChoices(current => ({ ...current, [keyOf(row)]: event.target.value }))}>
          <option value="" disabled>Select plate number</option>
          {row.vehicles.map(v => <option key={v.plate} value={v.plate} disabled={!!v.restriction}>{`${v.plate} \u2014 ${v.vehicle}`}{v.restriction ? ' (Restricted)' : ''}</option>)}
        </Select>;
      } },
      { key: 'status', label: 'Parking Status', render: (row: Owner) => {
        const vehicle = chosen(row);
        if (!vehicle) return <span className="text-xs text-slate-500">Select the vehicle presented at the entrance.</span>;
        return <div className="space-y-1">
          <div className="flex flex-wrap gap-2">
            <Badge variant={vehicle.parked ? 'info' : 'default'}>{vehicle.parked ? 'Inside' : 'Outside'}</Badge>
            <Badge variant={vehicle.restriction ? 'warning' : 'success'}>{vehicle.restriction ? 'Restricted' : 'Eligible'}</Badge>
          </div>
          {vehicle.restriction && <p className="text-xs text-slate-600">{vehicle.restriction}</p>}
        </div>;
      } },
      { key: 'actions', label: 'Actions', render: (row: Owner) => {
        const vehicle = chosen(row);
        return <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!vehicle} onClick={() => vehicle && openHistory(vehicle)}>View History<span className="sr-only"> for {vehicle?.plate ?? row.name}</span></Button>
          <Button size="sm" variant={vehicle?.parked ? "primary" : "success"} disabled={!vehicle?.manual_target || (!vehicle.parked && !!vehicle.restriction)} onClick={() => vehicle && openManual(vehicle)}>
            {vehicle?.parked ? "Manual Exit" : "Manual Entry"}<span className="sr-only"> for {vehicle?.plate ?? row.name}</span>
          </Button>
        </div>;
      } },
    ]} />}
    <ListPager meta={records?.meta ?? null} onChange={setPage} label="vehicles" />
  </>;
}

function VehicleHistory({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const [page, setPage] = useState(1);
  return <Modal open onClose={onClose} title={`Parking history \u00b7 ${vehicle.plate}`} size="xl">
    <p className="mb-4 text-sm text-slate-600">{[vehicle.name, vehicle.vehicle, 'Last seven campus days'].filter(Boolean).join(' \u00b7 ')}</p>
    <HistoryPage key={page} plate={vehicle.plate} page={page} setPage={setPage} />
  </Modal>;
}

function HistoryPage({ plate, page, setPage }: { plate: string; page: number; setPage: (page: number) => void }) {
  const { records, error, retry } = useRecords<HistoryRow>('/api/staff/access-records/history', page, { plate });
  const lastPage = records?.meta.last_page;
  useEffect(() => {
    if (lastPage !== undefined && page > lastPage) setPage(lastPage);
  }, [lastPage, page, setPage]);
  return <>
    <RecordStatus error={error} loading={!records} retry={retry} />
    {records && (records.data.length ? <Table data={records.data} columns={[
      { key: 'date', label: 'Date', render: (row: HistoryRow) => formatCampusDate(row.date) },
      { key: 'plate', label: 'Plate' },
      { key: 'entry', label: 'Entry', render: (row: HistoryRow) => time(row.entry_at) },
      { key: 'exit', label: 'Exit', render: (row: HistoryRow) => time(row.exit_at) },
      { key: 'duration', label: 'Duration', render: (row: HistoryRow) => duration(row.duration_seconds) },
      { key: 'result', label: 'Access Result', render: (row: HistoryRow) => <div className="space-y-1">
        <Badge variant={row.kind === 'denied' ? 'danger' : row.parked ? 'info' : 'success'}>{row.kind === 'denied' ? 'Denied' : row.parked ? 'Currently Parked' : 'Completed'}</Badge>
        {row.kind === 'denied' && <p className="text-xs text-slate-600">{time(row.date)}{row.reason ? ` \u00b7 ${row.reason}` : ''}</p>}
      </div> },
      { key: 'method', label: 'Method', render: (row: HistoryRow) => row.kind === 'denied'
        ? `${row.direction === 'in' ? 'Entry' : 'Exit'} \u00b7 ${row.entry_method ? methodName[row.entry_method] : '\u2014'}`
        : <div className="space-y-1 text-xs">
          {row.entry_method && <p>Entry \u00b7 {methodName[row.entry_method]}</p>}
          {row.exit_method && <p>Exit \u00b7 {methodName[row.exit_method]}</p>}
        </div> },
    ]} /> : <p className="py-8 text-center text-sm text-slate-500">No parking activity in the last seven days.</p>)}
    <ListPager meta={records?.meta ?? null} onChange={setPage} label="records" />
  </>;
}
