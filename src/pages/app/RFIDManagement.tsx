import { PAGE_SECTIONS, selectedSection } from '../../lib/pageSections';
import { accessDashboardFilters } from '../../lib/dashboardFilters';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, Card, Badge, Table, SearchBar, Select, Button } from '../../components/ui';
import { apiRequest } from '../../lib/apiClient';
import { useLiveLoad } from '../../lib/liveSync';
import { formatCampusDateTime } from '../../lib/datetime';
import GateSimulator, { useSimulatorAvailable } from '../../components/GateSimulator';
import RfidInventoryPanel from '../../components/RfidInventoryPanel';
import RfidHolderAssignment from '../../components/RfidHolderAssignment';
import ListPager from '../../components/ListPager';
import { listMeta, listPath, type ListMeta } from '../../lib/listPage';
import { CreditCard } from 'lucide-react';
import StaffVehicleRecords from '../../components/StaffVehicleRecords';
import VehicleRelease from './VehicleRelease';
import { StaffTransactionHistory } from './ParkingOperations';


interface AccessEvent {
  event_datetime: string | null;
  direction: 'in' | 'out';
  access_method: 'rfid' | 'qr' | 'manual';
  auth_result: 'granted' | 'denied';
  denial_reason: string | null;
  plate_number: string | null;
  party_name: string | null;
}
const METHOD_LABEL = { rfid: 'RFID', qr: 'Visitor QR', manual: 'Staff override' } as const;

function AccessRecords() {
  const [params] = useSearchParams();
  const initial = accessDashboardFilters(params.toString());
  const [filters, setFilters] = useState({ ...initial, method: params.has('method') ? initial.method : '' });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const setFilter = (key: keyof typeof filters, value: string) => {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
  };
  const path = listPath('/api/access-events', page, { ...filters, search: query, per_page: 20 });

  return <Card>
    <div className="px-5 pt-5 pb-3">
      <SearchBar value={search} onChange={value => setSearch(value.slice(0, 100))} placeholder="Search by user name or plate number">
        <Select value={filters.method} onChange={event => setFilter('method', event.target.value)} aria-label="Access method">
          <option value="">All methods</option><option value="rfid">RFID</option><option value="qr">Visitor QR</option><option value="manual">Staff override</option>
        </Select>
        <Select value={filters.direction} onChange={event => setFilter('direction', event.target.value)} aria-label="Direction">
          <option value="">Entry and exit</option><option value="in">Entry</option><option value="out">Exit</option>
        </Select>
        <Select value={filters.result} onChange={event => setFilter('result', event.target.value)} aria-label="Result">
          <option value="">All results</option><option value="granted">Granted</option><option value="denied">Denied</option>
        </Select>
        <Select value={filters.date} onChange={event => setFilter('date', event.target.value)} aria-label="Date">
          <option value="">All dates</option><option value="today">Today</option>
        </Select>
      </SearchBar>
    </div>
    <AccessEventsPage key={path} path={path} setPage={setPage} />
  </Card>;
}

function AccessEventsPage({ path, setPage }: { path: string; setPage: (page: number) => void }) {
  const [records, setRecords] = useState<{ data: AccessEvent[]; meta: ListMeta } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const result = await apiRequest<{ data: AccessEvent[]; meta: ListMeta }>(path);
    return { data: result.data, meta: listMeta(result.meta) };
  }, [path]);
  const retry = useLiveLoad(load, ['parking'], setRecords, setError, true);
  useEffect(() => {
    if (records && records.meta.current_page > records.meta.last_page) setPage(records.meta.last_page);
  }, [records, setPage]);

  return <>
    {error && <div role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error} <Button size="sm" variant="outline" onClick={() => void retry()}>Retry</Button></div>}
    {!records && !error && <p role="status" className="py-10 text-center text-sm text-slate-500">Loading access activity\u2026</p>}
    {records && <Table data={records.data} columns={[
      { key: 'date', label: 'Date & Time', render: (row: AccessEvent) => formatCampusDateTime(row.event_datetime) },
      { key: 'party', label: 'User / Visitor', render: (row: AccessEvent) => row.party_name || 'Not identified' },
      { key: 'plate', label: 'Plate Number', render: (row: AccessEvent) => <span className="font-mono font-semibold text-[#080677]">{row.plate_number ?? '\u2014'}</span> },
      { key: 'direction', label: 'Direction', render: (row: AccessEvent) => row.direction === 'in' ? 'Entry' : 'Exit' },
      { key: 'method', label: 'Method', render: (row: AccessEvent) => METHOD_LABEL[row.access_method] },
      { key: 'result', label: 'Result', render: (row: AccessEvent) => <div className="space-y-1">
        <Badge variant={row.auth_result === 'granted' ? 'success' : 'danger'}>{row.auth_result === 'granted' ? 'Granted' : 'Denied'}</Badge>
        {row.denial_reason && <p className="text-xs text-red-700">{row.denial_reason}</p>}
      </div> },
    ]} />}
    <ListPager meta={records?.meta ?? null} onChange={setPage} label="events" />
  </>;
}

function StaffAccessWorkspace({ simulator }: { simulator: boolean | null }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const view = requested === 'releases' ? 'releases' : requested === 'transactions' ? 'transactions'
    : requested === 'activity' || ['method', 'direction', 'date', 'result'].some(key => params.has(key)) ? 'activity'
    : 'vehicles';
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Access records view" className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {([['vehicles', 'Registered Vehicles'], ['activity', 'Access Activity'], ['transactions', 'Parking Transactions'], ['releases', 'Emergency Releases']] as const).map(([key, label]) =>
          <button key={key} type="button" aria-pressed={key === view} onClick={() => setParams(key === 'vehicles' ? {} : { view: key })}
            className={`min-h-10 rounded-lg px-3 text-sm ${key === view ? 'bg-white font-semibold text-[#080677] shadow-sm' : 'text-slate-500'}`}>{label}</button>)}
      </div>
      {simulator === true && <Link className="text-sm font-medium text-[#2563EB] underline" to="/app/rfid/simulator">Gate Simulator</Link>}
    </div>
    {view === 'vehicles' && <StaffVehicleRecords />}
    {view === 'activity' && <AccessRecords key={params.toString()} />}
    {view === 'transactions' && <StaffTransactionHistory />}
    {view === 'releases' && <VehicleRelease embedded />}
  </div>;
}

export default function RFIDManagement() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const simulator = useSimulatorAvailable();
  const tab = selectedSection(PAGE_SECTIONS.rfid, pathname, user?.role === 'admin' ? 'RFID Credentials' : 'Access Records');

  return (
    <div className="animate-fadein">
      <PageHeader backToDashboard title={tab === 'Access Records' ? 'RFID Access Records' : tab} />

      {/* PASS: local USB reader shortcut. Not on RFID Credentials: assignment reads the USB reader in its own scan field. */}
      {(user?.role === 'parking_staff' || user?.role === 'admin') && tab !== 'RFID Inventory' && tab !== 'RFID Credentials' && <Card className="mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><p className="text-sm font-semibold text-[#080677]">Physical USB RFID reader</p><p className="mt-1 text-xs leading-relaxed text-slate-500">{user?.role === 'parking_staff' ? 'Use the USB reader on the gate PC to record entries and exits.' : 'Open on the gate PC with the reader connected and the local reader service running. Use the reader window to record actual entries and exits.'}</p></div>
        <a href="http://127.0.0.1:8787/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#080677] px-4 py-2 text-sm font-medium text-white hover:bg-[#0a0a99] focus:outline-none focus:ring-2 focus:ring-[#080677] focus:ring-offset-2"><CreditCard size={16}/>Open USB reader</a>
      </Card>}

      {tab === 'Access Records' && user?.role === 'parking_staff' && <StaffAccessWorkspace simulator={simulator} />}
      {tab === 'RFID Credentials' && user?.role === 'admin' && <Card><RfidHolderAssignment onAssigned={() => {}} /></Card>}
      {tab === 'RFID Inventory' && user?.role === 'admin' && <RfidInventoryPanel />}
      {tab === 'Gate Simulator' && simulator === false && <p role="alert" className="text-sm text-slate-500">The development gate simulator is not available for this account.</p>}
      {tab === 'Gate Simulator' && simulator && <GateSimulator onScanned={() => {}} />}
    </div>
  );
}
