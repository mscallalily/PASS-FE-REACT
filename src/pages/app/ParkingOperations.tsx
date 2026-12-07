import ListPager from '../../components/ListPager';
import { listMeta, type ListMeta } from '../../lib/listPage';
import { transactionDashboardFilters } from '../../lib/dashboardFilters';
import ParkingLayoutExport from '../../components/ParkingLayoutExport';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useLocation, useNavigate, Navigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, Card, Badge, Button, Table, SearchBar, Select, Modal, Toast, Input } from '../../components/ui';
import { ageSensorAvailability, loadSensorSnapshot, type SensorSnapshot } from '../../lib/sensorAvailability';
import { apiRequest } from '../../lib/apiClient';
import { formatCampusDateTime } from '../../lib/datetime';
import { useLiveLoad, useLiveSync, POLL_MS, type Topic } from '../../lib/liveSync';
import { MapData, MapSlot, slotFill, withProposedLayout } from '../../components/ParkingMap';
import ParkingMapView, { PARKING_VIEW_KEY, savedParkingView } from '../../components/ParkingMapView';
import ParkingAvailabilityMap from '../../components/ParkingAvailabilityMap';
import SelectedParkingStats from '../../components/SelectedParkingStats';
import { Car, CheckCircle, Wrench, AlertTriangle, MapPin, Box, Map as MapIcon } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';

// ----------------------------------------------------------------------------- types

interface AreaStats {
  parking_area_id: number;
  area_code: string;
  area_name: string;
  capacity: number;
  occupied: number;
  recorded_occupied?: number;
  unverified_occupied?: number;
  sensor_unavailable?: number;
  confirmed?: number;
  awaiting_confirmation?: number;
  maintenance: number;
  available: number;
  occupancy_percent: number;
}

/** Vehicles inside, from active parking transactions (server: ParkingStats::inside). */
interface Inside {
  total: number;
  cars: number;
  motorcycles: number;
  visitors: number;
  awaiting_confirmation: number;
  with_slot: number;
  distinct_slots: number;
  consistent: boolean;
}

interface Overview {
  inside?: Inside;
  areas: AreaStats[];
  overall: Omit<AreaStats, 'parking_area_id' | 'area_code' | 'area_name'>;
  hourly: { hour: string; total: number; areas: Record<number, number> }[];
  open_incidents: number;
}

interface TransactionRow {
  transaction_id: number;
  ticket_number: string;
  plate_number: string;
  vehicle_type: string | null;
  party_type: 'user' | 'visitor';
  party_name: string | null;
  owner_code: string | null;
  user_category: 'student' | 'faculty' | 'employee' | 'visitor' | string | null;
  slot_id: number | null;
  slot_code: string | null;
  parking_area: string | null;
  entry_datetime: string | null;
  exit_datetime: string | null;
  duration: string;
  access_method: 'rfid' | 'qr' | 'manual';
  transaction_status: 'active' | 'completed' | 'force_closed' | 'cancelled';
  slot_confirmed: boolean;
  open_incident_id: number | null;
}

type ToastState = { message: string; type: 'success' | 'error' } | null;

// ----------------------------------------------------------------------------- helpers

const formatDateTime = (iso: string | null) => formatCampusDateTime(iso);

const METHOD_LABEL: Record<string, string> = { rfid: 'RFID', qr: 'Visitor QR', manual: 'Staff override' };

/** Whether vehicles inside, active parking transactions and held slots agree. */
function Reconciliation({ inside }: { inside?: Inside }) {
  if (!inside) return null;
  return inside.consistent ? (
    <p className="text-xs text-slate-500 flex items-center gap-1.5"><CheckCircle size={13} className="text-green-600" />
      Records agree: {inside.total} vehicle{inside.total === 1 ? '' : 's'} inside = {inside.total} active parking transaction{inside.total === 1 ? '' : 's'} = {inside.distinct_slots} distinct slot{inside.distinct_slots === 1 ? '' : 's'} held.
      {inside.awaiting_confirmation > 0 && `  ${inside.awaiting_confirmation} assigned slot(s) are not yet confirmed by staff but stay unavailable.`}
    </p>
  ) : (
    <p className="text-xs text-red-600 flex items-center gap-1.5"><AlertTriangle size={13} />
      Records do not agree: {inside.total} active transactions, {inside.with_slot} with a slot, {inside.distinct_slots} distinct slots. Check Entry &amp; Exit Records.
    </p>
  );
}

const STATUS_BADGE: Record<TransactionRow['transaction_status'], 'warning' | 'success' | 'default' | 'danger'> = {
  active: 'warning',
  completed: 'success',
  force_closed: 'default',
  cancelled: 'danger',
};

/**
 * Load data now, and again whenever one of `topics` changes anywhere (shared
 * refresh, see lib/liveSync). The returned function reloads this data and
 * asks every other open screen to check for changes, for use after an action.
 */
function usePolling<T>(load: () => Promise<T>, onData: (d: T) => void, onError: (m: string) => void, topics: Topic[] = ['parking', 'violations'], pollVisible = false) {
  const run = useLiveLoad(load, topics, onData, onError, pollVisible);
  const { refreshNow } = useLiveSync();

  return useCallback(() => { void run(); refreshNow(); }, [run, refreshNow]);
}
function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm text-red-600">{message}</p>
    </div>
  );
}

// ----------------------------------------------------------- observed slot report

function ReportSlotModal({ transaction, presetSlot, onClose, onDone }: {
  transaction: { transaction_id: number; plate_number: string; slot_code: string | null } | null;
  presetSlot?: string;
  onClose: () => void;
  onDone: (message: string, type: 'success' | 'error') => void;
}) {
  const [slotCode, setSlotCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setSlotCode(presetSlot ?? ''); setError(''); }, [transaction, presetSlot]);

  const submit = async () => {
    if (!transaction || !slotCode.trim()) { setError('Enter the slot where the vehicle is actually parked.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await apiRequest<{ status: string; message: string }>(`/api/parking/transactions/${transaction.transaction_id}/observed-slot`, {
        method: 'POST',
        body: { slot_code: slotCode.trim().toUpperCase() },
      });
      onDone(r.message, r.status === 'incident' || r.status === 'updated' ? 'error' : 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The report could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!transaction} onClose={() => !busy && onClose()} title="Report Actual Parking Slot" size="sm">
      {transaction && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            <span className="font-mono font-bold text-[#132A4A]">{transaction.plate_number}</span> is assigned to{' '}
            <span className="font-semibold">{transaction.slot_code ?? 'no slot'}</span>. Enter the slot where you see the vehicle.
            The same slot confirms the assignment; a different slot records a wrong-slot incident and alerts Parking Staff.
          </p>
          <Input label="Observed slot" placeholder="e.g. C-08 or M-15" value={slotCode} onChange={e => setSlotCode(e.target.value)} disabled={busy} autoFocus />
          {error && <ErrorBox message={error} />}
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button onClick={submit} disabled={busy}>{busy ? 'Saving...' : 'Submit Report'}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------- entry & exit records

function EntryExitRecords({ areas, notify }: {
  areas: AreaStats[];
  notify: (m: string, t?: 'success' | 'error') => void;
}) {
  const [rows, setRows] = useState<TransactionRow[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const [params] = useSearchParams();
  const initial = transactionDashboardFilters(params.toString());
  const [status, setStatus] = useState(initial.status);
  const [date, setDate] = useState('');
  const [method, setMethod] = useState('');
  const [category, setCategory] = useState(initial.category);
  useEffect(() => { const next = transactionDashboardFilters(params.toString()); setStatus(next.status); setCategory(next.category); setPage(1); }, [params]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<ListMeta | null>(null);
  const [reportFor, setReportFor] = useState<TransactionRow | null>(null);
  const [debounced, setDebounced] = useState('');

  useEffect(() => { const t = setTimeout(() => { setDebounced(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), per_page: '20' });
    if (debounced.trim()) params.set('search', debounced.trim());
    if (area) params.set('area', area);
    if (status) params.set('status', status);
    if (date) params.set('date', date);
    if (method) params.set('method', method);
    if (category) params.set('category', category);
    return apiRequest<{ data: TransactionRow[]; meta: ListMeta }>(`/api/parking/transactions?${params}`);
  }, [debounced, area, status, date, method, category, page]);

  const refresh = usePolling(load, result => {
    setRows(result.data);
    const next = listMeta(result.meta);
    setMeta(next);
    if (page > next.last_page) setPage(next.last_page);
  }, setError);

  return (
    <Card>
      <div className="p-5 space-y-3 border-b border-slate-50">
        <SearchBar value={search} onChange={value => setSearch(value.slice(0, 100))} placeholder="Search by plate, driver, visitor, or slot">
          <Select value={area} onChange={e => { setArea(e.target.value); setPage(1); }}>
            <option value="">All Areas</option>
            {areas.map(a => <option key={a.parking_area_id} value={a.parking_area_id}>{a.area_name}</option>)}
          </Select>
          <Select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            <option value="active">Parked (active)</option>
            <option value="completed">Completed</option>
          </Select>
          <Select value={date} onChange={e => { setDate(e.target.value); setPage(1); }}>
            <option value="">All Dates</option>
            <option value="today">Today</option>
          </Select>
          <Select value={method} onChange={e => { setMethod(e.target.value); setPage(1); }} aria-label="Access method">
            <option value="">All Methods</option>
            <option value="rfid">RFID</option>
            <option value="qr">Visitor QR</option>
            <option value="manual">Staff override</option>
          </Select>
          <Select value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} aria-label="User category">
            <option value="">All Users</option>
            <option value="student">Students</option>
            <option value="faculty">Faculty</option>
            <option value="employee">Employees</option>
            <option value="visitor">Visitors</option>
          </Select>
        </SearchBar>
      </div>
      {error && <div className="mx-5 mt-4"><ErrorBox message={`Unable to load parking transactions: ${error}`} /></div>}
      {rows === null && !error ? (
        <p className="py-16 text-center text-sm text-slate-400">Loading parking transactions...</p>
      ) : (
        <Table
          columns={[
            { key: 'plate', label: 'Plate', render: (t: TransactionRow) => (
              <div>
                <span className="font-mono font-bold text-[#132A4A]">{t.plate_number}</span>
                {t.vehicle_type && <p className="text-xs text-slate-400">{t.vehicle_type}</p>}
              </div>
            )},
            { key: 'party', label: 'Driver / Visitor', render: (t: TransactionRow) => (
              <div>
                <p>{t.party_name ?? '—'}</p>
                <p className="text-xs text-slate-400">{t.party_type === 'visitor' ? 'Visitor' : <><span className="capitalize">{t.user_category ?? 'User'}</span></>}</p>
              </div>
            )},
            { key: 'slot', label: 'Slot', render: (t: TransactionRow) => (
              <div>
                <span className="font-mono font-semibold">{t.slot_code ?? '—'}</span>
                {t.transaction_status === 'active' && !t.slot_confirmed && <p className="text-[10px] text-amber-600">Not yet confirmed</p>}
                {t.open_incident_id && <p className="text-[10px] font-semibold text-red-600 flex items-center gap-1"><AlertTriangle size={10} /> Wrong-slot report</p>}
              </div>
            )},
            { key: 'area', label: 'Area', render: (t: TransactionRow) => t.parking_area ?? '—' },
            { key: 'entry', label: 'Entry', render: (t: TransactionRow) => formatDateTime(t.entry_datetime) },
            { key: 'exit', label: 'Exit', render: (t: TransactionRow) => formatDateTime(t.exit_datetime) },
            { key: 'duration', label: 'Duration', render: (t: TransactionRow) => (
              <span className={t.transaction_status === 'active' ? 'text-amber-600 font-semibold' : ''}>
                {t.duration}{t.transaction_status === 'active' && ' (parked)'}
              </span>
            )},
            { key: 'method', label: 'Method', render: (t: TransactionRow) => METHOD_LABEL[t.access_method] ?? t.access_method },
            { key: 'status', label: 'Status', render: (t: TransactionRow) => (
              <Badge variant={STATUS_BADGE[t.transaction_status]}>{t.transaction_status === 'active' ? 'parked' : t.transaction_status.replace('_', ' ')}</Badge>
            )},
            { key: 'actions', label: 'Actions', render: (t: TransactionRow) => t.transaction_status === 'active'
              ? <Button size="sm" variant="ghost" onClick={() => setReportFor(t)}><MapPin size={14} /> Report slot</Button>
              : <span className="text-xs text-slate-300">—</span> },
          ]}
          data={rows ?? []}
        />
      )}
      <ListPager meta={meta} onChange={setPage} label="transactions" />

      <ReportSlotModal
        transaction={reportFor}
        onClose={() => setReportFor(null)}
        onDone={(message, type) => { setReportFor(null); notify(message, type); refresh(); }}
      />
    </Card>
  );
}

export function StaffTransactionHistory() {
  const [areas, setAreas] = useState<AreaStats[]>([]);
  const [toast, setToast] = useState<ToastState>(null);
  const load = useCallback(() => apiRequest<Overview>('/api/parking/overview'), []);
  usePolling(load, data => setAreas(data.areas), () => {});
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.type === 'error' ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  return <>
    {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    <EntryExitRecords areas={areas} notify={(message, type = 'success') => setToast({ message, type })} />
  </>;
}

// ------------------------------------------------------------- occupancy monitor

const AREA_COLORS = ['#2563EB', '#F59E0B', '#10B981', '#8B5CF6'];

function WrongSlotNotice({ count, to }: { count: number; to: string }) {
  const navigate = useNavigate();
  if (count <= 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <AlertTriangle size={18} className="text-amber-600 shrink-0" />
      <p className="flex-1 min-w-[200px] text-sm text-amber-800">{count} unresolved wrong-slot incident(s) need attention.</p>
      <Button size="sm" variant="outline" onClick={() => navigate(to)}>Open Violations</Button>
    </div>
  );
}

function ParkingByHour({ overview, error }: { overview: Overview | null; error: string }) {
  if (!overview) return error ? <ErrorBox message={`Unable to load hourly parking: ${error}`} />
    : <p className="py-6 text-center text-sm text-slate-400">Loading hourly parking...</p>;

  const hourly = overview.hourly.map(h => ({
    hour: h.hour,
    ...Object.fromEntries(overview.areas.map(a => [a.area_name, h.areas[a.parking_area_id] ?? 0])),
  }));

  return <>
    {error && <ErrorBox message={`Showing the last loaded hourly parking figures. ${error}`} />}
    <Card className="min-w-0 p-4 sm:p-5">
      <h3 className="font-semibold text-slate-700 mb-1">Vehicles Parked by Hour (Today)</h3>
      <p className="mb-2 text-xs text-slate-400">Vehicles present at any time during each hour.</p>
      <ResponsiveContainer width="100%" height={192}>
        <BarChart data={hourly}>
          <XAxis dataKey="hour" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={{ borderRadius: 12, border: 'none' }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {overview.areas.map((a, i) => (
            <Bar key={a.parking_area_id} dataKey={a.area_name} stackId="areas" fill={AREA_COLORS[i % AREA_COLORS.length]} radius={i === overview.areas.length - 1 ? [4, 4, 0, 0] : undefined} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </Card>
  </>;
}

// ------------------------------------------------------------- parking layout

interface MapResponse extends MapData {
  generated_at: string;
  inside?: Inside;
  areas: AreaStats[];
  overall: Overview['overall'];
  gate: { gate_id: number; gate_code: string; gate_name: string; gate_status: string } | null;
}

/** Slots whose status or occupant changed between two polls. */
function changedSlots(previous: MapSlot[] | undefined, next: MapSlot[]) {
  if (!previous) return new Set<number>();
  const before = new Map(previous.map(s => [s.slot_id, `${s.status}:${s.occupant?.transaction_id ?? ''}`]));
  return new Set(next.filter(s => before.has(s.slot_id) && before.get(s.slot_id) !== `${s.status}:${s.occupant?.transaction_id ?? ''}`).map(s => s.slot_id));
}

export function StaffParkingLayout({ highlight = null, onHighlight }: { highlight?: string | null; onHighlight?: () => void }) {
  const [toast, setToast] = useState<ToastState>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.type === 'error' ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  return <>
    {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    <ParkingLayout notify={(message, type = 'success') => setToast({ message, type })} highlight={highlight} onHighlight={onHighlight} />
  </>;
}

function ParkingLayout({ notify, highlight, onHighlight }: {
  notify: (m: string, t?: 'success' | 'error') => void;
  highlight: string | null;
  onHighlight?: () => void;
}) {
  const [rawData, setData] = useState<MapResponse | null>(null);
  const [sensorClock, setSensorClock] = useState(performance.now());
  const sensorLoadedAt = useRef(performance.now());
  const data = rawData ? ageSensorAvailability(rawData, sensorClock - sensorLoadedAt.current) : null;
  useEffect(() => { const timer = setInterval(() => setSensorClock(performance.now()), 1000); return () => clearInterval(timer); }, []);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ code: string; key: number } | null>(null);
  const [reportFor, setReportFor] = useState<{ transaction_id: number; plate_number: string; slot_code: string | null } | null>(null);
  const [activeVehicles, setActiveVehicles] = useState<TransactionRow[]>([]);
  const [otherTxn, setOtherTxn] = useState('');
  const [maintenanceReason, setMaintenanceReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'3d' | 'plan'>(savedParkingView);
  const [gateMenu, setGateMenu] = useState(false);
  const [openIncidents, setOpenIncidents] = useState(0);
  const [incidentError, setIncidentError] = useState('');
  const loadIncidents = useCallback(() => apiRequest<Pick<Overview, 'open_incidents'>>('/api/parking/overview'), []);
  usePolling(loadIncidents, result => setOpenIncidents(result.open_incidents ?? 0), setIncidentError, ['parking', 'violations'], true);
  const [recent, setRecent] = useState<Set<number>>(() => new Set());
  const previous = useRef<MapSlot[] | undefined>(undefined);

  const load = useCallback(() => loadSensorSnapshot(() => apiRequest<MapResponse>('/api/parking/map').then(withProposedLayout)), []);
  const onData = useCallback(({ value: d, requestStartedAt }: SensorSnapshot<MapResponse>) => {
    setRecent(changedSlots(previous.current, d.slots));
    previous.current = d.slots;
    sensorLoadedAt.current = requestStartedAt; setSensorClock(performance.now());
    setData(d);
  }, []);
  const refresh = usePolling(load, onData, setError, ['parking', 'violations'], true);

  // Changed slots flash briefly; the 3D view renders every frame while marked.
  useEffect(() => {
    if (recent.size === 0) return;
    const timer = setTimeout(() => setRecent(new Set()), 5000);
    return () => clearTimeout(timer);
  }, [recent]);

  const chooseView = (v: '3d' | 'plan') => {
    setView(v);
    try { localStorage.setItem(PARKING_VIEW_KEY, v); } catch { /* preference only */ }
  };

  const selected = data?.slots.find(s => s.slot_id === selectedId) ?? null;

  useEffect(() => {
    setOtherTxn('');
    setMaintenanceReason('');
    if (selectedId !== null) {
      apiRequest<{ data: TransactionRow[] }>('/api/parking/transactions?status=active')
        .then(r => setActiveVehicles(r.data))
        .catch(() => setActiveVehicles([]));
    }
  }, [selectedId]);

  const report = async (transactionId: number, slotId: number) => {
    setBusy(true);
    try {
      const r = await apiRequest<{ status: string; message: string }>(`/api/parking/transactions/${transactionId}/observed-slot`, { method: 'POST', body: { slot_id: slotId } });
      notify(r.message, r.status === 'incident' || r.status === 'updated' ? 'error' : 'success');
      setSelectedId(null);
      refresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The report could not be saved.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const setSlotStatus = async (slot: MapSlot, slotStatus: 'available' | 'maintenance') => {
    setBusy(true);
    try {
      const r = await apiRequest<{ message: string }>(`/api/parking/slots/${slot.slot_id}`, { method: 'PATCH', body: { slot_status: slotStatus, reason: maintenanceReason.trim() || null } });
      notify(r.message);
      setSelectedId(null);
      refresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The slot could not be updated.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const legend: [React.CSSProperties, string][] = [
    [{ background: '#22C55E' }, 'Available'],
    [{ background: '#EF4444' }, 'Occupied'],
    [{ background: '#9CA3AF' }, 'Maintenance / disabled'],
    [{ background: '#F59E0B' }, 'Sensor offline or uncertain'],
    [{ background: '#EF4444', outline: '1.5px dashed #FFFFFF', outlineOffset: -3 }, 'Occupied, location not yet confirmed'],
    [{ background: '#FFFFFF', border: '1px dashed #94A3B8' }, 'Painted bay, not a PASS slot'],
  ];
  const scope = focus?.code ?? 'ALL';
  const stats = scope === 'ALL' ? data?.overall : data?.areas.find(area => area.area_code === scope);
  const hasUnmappedSlots = data?.slots.some(slot => !slot.placed && (scope === 'ALL' || slot.area_code === scope));
  const others = activeVehicles.filter(t => t.transaction_id !== selected?.occupant?.transaction_id);
  const colors = selected ? slotFill(selected) : null;
  const gateOnline = (data?.gate?.gate_status ?? 'online') === 'online';
  const segment = (active: boolean) =>
    `px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${active ? 'bg-[#132A4A] text-white' : 'text-slate-600 hover:bg-blue-50'}`;

  return (
    <section aria-label="Parking Layout" className="space-y-5">
      <WrongSlotNotice count={openIncidents} to="/app/violations" />
      {incidentError && <ErrorBox message="Unable to refresh wrong-slot alerts." />}
      <Card className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Map style">
            <button type="button" onClick={() => chooseView('3d')} className={segment(view === '3d')} aria-pressed={view === '3d'}><Box size={13} /> 3D view</button>
            <button type="button" onClick={() => chooseView('plan')} className={segment(view === 'plan')} aria-pressed={view === 'plan'}><MapIcon size={13} /> Plan view</button>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Map area">
            {[['ALL', 'Whole site'], ['MC', 'Motorcycle Parking'], ['CAR', 'Car Parking']].map(([code, label]) => (
              <button key={code} type="button" onClick={() => setFocus({ code, key: Date.now() })}
                className={segment(scope === code)} aria-pressed={scope === code}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 ml-auto">
            <Link to="/app/rfid/monitor?view=transactions" className="text-sm font-medium text-[#2563EB] underline">Parking Transactions</Link>
            <Link to="/app/rfid/monitor" className="text-sm font-medium text-[#2563EB] underline">Manual Access</Link>
          </div>
        </div>

        {stats && <SelectedParkingStats stats={stats} scope={scope} inside={data?.inside} />}
        {data && !stats && <p role="status" className="text-sm text-slate-500">Statistics unavailable for this area.</p>}
        {hasUnmappedSlots && <p role="note" className="text-xs text-amber-800">Some configured slots are missing from the map. Verify their physical location before use.</p>}

        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium">
          {legend.map(([style, label]) => (
            <div key={label} className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded" style={style} />
              <span className="text-slate-500">{label}</span>
            </div>
          ))}
          <div className="flex items-center gap-1.5"><AlertTriangle size={12} className="text-amber-500" /><span className="text-slate-500">Wrong-slot report</span></div>
        </div>

        {error && <ErrorBox message={data ? `Showing the last loaded map. ${error}` : `Unable to load the parking map: ${error}`} />}

        {!data ? (
          !error && <p className="py-16 text-center text-sm text-slate-400">Loading parking map...</p>
        ) : (
          <>
            <ParkingMapView showDesignDetails={false} viewMode={view} onUsePlan={() => chooseView('plan')} data={data} highlight={highlight} selectedId={selectedId} recent={recent} gateOnline={gateOnline}
              focusArea={focus} onSelect={s => setSelectedId(s.slot_id)} onGate={() => setGateMenu(true)} />
            <p className="text-xs text-slate-400">
              Drag to pan · scroll, pinch or use the buttons to zoom · select a slot for details{view === '3d' ? ' · select the Main Entrance / Exit for gate details' : ''}. Updates automatically: checks for changes every {POLL_MS / 1000} seconds while this tab is open.{' '}
              {highlight && (
                <button type="button" className="text-[#2563EB] hover:underline" onClick={onHighlight}>Clear highlight of {highlight}</button>
              )}
            </p>
            {data.inside?.consistent === false && <Reconciliation inside={data.inside} />}
          </>
        )}
      </Card>

      <Modal open={!!selected} onClose={() => !busy && setSelectedId(null)} title={`Slot ${selected?.slot_code ?? ''}`} size="sm">
        {selected && colors && (
          <div className="space-y-4">
            <div className="w-full h-20 rounded-xl flex flex-col items-center justify-center"
              style={{ background: colors.fill, color: colors.text, border: `2px ${colors.dash ? 'dashed' : 'solid'} ${colors.stroke}` }}>
              <p className="font-bold text-2xl">{selected.slot_code}</p>
              <p className="text-xs capitalize">{selected.status === 'occupied' && !selected.occupant ? 'Sensor occupied · identity unverified' : selected.status === 'occupied' && !selected.occupant?.confirmed ? 'Occupied · location not yet confirmed' : selected.status}</p>
            </div>

            <div className="space-y-2">
              {[
                ['Slot number', selected.slot_code],
                ['Parking area', selected.area_name],
                ...(selected.sensor ? [['Slot sensor', `${selected.sensor.state} · ${selected.sensor.online ? 'online' : 'offline'}`], ['Sensor last seen', formatDateTime(selected.sensor.last_seen_at)]] : []),
                ['Slot status', selected.status === 'occupied' ? 'Occupied' : selected.status === 'maintenance' ? 'Maintenance / disabled' : selected.status === 'unknown' ? 'Sensor offline or uncertain' : 'Available'],
                ...(selected.accessible ? [['Slot type', 'Accessible (PWD)']] : []),
                ['Map position', data?.geometry.proposed_slot_codes?.includes(selected.slot_code) ? 'Proposed position · campus confirmation pending' : selected.placed ? 'Mapped on the proposed layout' : 'No confirmed map position'],
                ...(selected.occupant ? [
                  ['Plate number', selected.occupant.plate_number],
                  ['Vehicle type', selected.occupant.vehicle_type ?? '—'],
                  [selected.occupant.party_type === 'visitor' ? 'Visitor' : 'Owner', `${selected.occupant.party_name ?? '—'}${selected.occupant.owner_code ? ` · ${selected.occupant.owner_code}` : ''}`],
                  ['Entry time', formatDateTime(selected.occupant.entry_datetime)],
                  ['Access method', `${METHOD_LABEL[selected.occupant.access_method] ?? selected.occupant.access_method} · Main Entrance / Exit`],
                  ['Parking transaction', `#${selected.occupant.transaction_id} · active (vehicle inside)`],
                  ['Assigned slot', selected.slot_code],
                  ['Actual slot', selected.incident?.role === 'assigned_here' && selected.incident.observed_slot
                    ? `Reported at ${selected.incident.observed_slot}`
                    : selected.occupant.confirmed ? `Confirmed here · ${formatDateTime(selected.occupant.confirmed_at)}` : 'Not yet confirmed by staff'],
                ] : []),
                ...(selected.incident?.role === 'observed_here' ? [
                  ['Vehicle reported here', selected.incident.plate_number ?? '—'],
                  ['Its assigned slot', selected.incident.assigned_slot ?? '—'],
                ] : []),
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 text-sm border-b border-slate-50 pb-2">
                  <span className="text-slate-400">{k}</span>
                  <span className="font-medium text-right">{v}</span>
                </div>
              ))}
            </div>

            {selected.incident && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <p className="font-semibold flex items-center gap-1"><AlertTriangle size={14} /> Wrong-slot incident ({selected.incident.violation_status.replace('_', ' ')})</p>
                <p>{selected.incident.plate_number} is assigned to {selected.incident.assigned_slot} but was reported at {selected.incident.observed_slot}.</p>
              </div>
            )}

            {selected.status !== 'maintenance' && (
              <div className="space-y-2 pt-1">
                {selected.occupant && !selected.occupant.confirmed && (
                  <Button size="sm" variant="success" className="w-full justify-center" disabled={busy}
                    onClick={() => report(selected.occupant!.transaction_id, selected.slot_id)}>
                    <CheckCircle size={14} /> Confirm {selected.occupant.plate_number} is parked here
                  </Button>
                )}
                {selected.occupant && (
                  <Button size="sm" variant="outline" className="w-full justify-center" disabled={busy}
                    onClick={() => setReportFor({ transaction_id: selected.occupant!.transaction_id, plate_number: selected.occupant!.plate_number, slot_code: selected.slot_code })}>
                    <MapPin size={14} /> {selected.occupant.plate_number} is parked elsewhere
                  </Button>
                )}
                <div className="rounded-lg border border-slate-100 p-3 space-y-2">
                  <p className="text-xs font-medium text-slate-600">Report a different vehicle parked in {selected.slot_code}</p>
                  <div className="flex gap-2">
                    <select value={otherTxn} onChange={e => setOtherTxn(e.target.value)} disabled={busy} aria-label="Parked vehicle"
                      className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                      <option value="">Select a parked vehicle…</option>
                      {others.map(t => <option key={t.transaction_id} value={t.transaction_id}>{t.plate_number} (assigned {t.slot_code ?? '—'})</option>)}
                    </select>
                    <Button size="sm" variant="danger" disabled={busy || !otherTxn} onClick={() => report(Number(otherTxn), selected.slot_id)}>Report</Button>
                  </div>
                </div>
              </div>
            )}

            {!selected.occupant && (
              selected.status === 'maintenance' ? (
                <Button size="sm" variant="success" className="w-full justify-center" disabled={busy} onClick={() => setSlotStatus(selected, 'available')}>
                  <CheckCircle size={14} /> Return slot to service
                </Button>
              ) : (
                <div className="space-y-2">
                  <Input label="Maintenance reason (optional)" value={maintenanceReason} onChange={e => setMaintenanceReason(e.target.value)} disabled={busy} />
                  <Button size="sm" variant="secondary" className="w-full justify-center" disabled={busy} onClick={() => setSlotStatus(selected, 'maintenance')}>
                    <Wrench size={14} /> Mark slot as under maintenance
                  </Button>
                </div>
              )
            )}

            <Button size="sm" variant="outline" onClick={() => setSelectedId(null)} disabled={busy}>Close</Button>
          </div>
        )}
      </Modal>

      <ReportSlotModal
        transaction={reportFor}
        onClose={() => setReportFor(null)}
        onDone={(message, type) => { setReportFor(null); setSelectedId(null); notify(message, type); refresh(); }}
      />

      <Modal open={gateMenu} onClose={() => setGateMenu(false)} title={data?.gate?.gate_name ?? 'Main Entrance / Exit'} size="sm">
        <div className="space-y-4">
          <div className="space-y-2">
            {[
              ['Gate', `${data?.gate?.gate_code ?? 'MAIN-GATE'} · shared by cars and motorcycles`],
              ['Status', data?.gate ? data.gate.gate_status : 'Not configured'],
              ['Accepted credentials', 'RFID (campus users) · Visitor QR (visitors) · Verified manual access'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 text-sm border-b border-slate-50 pb-2">
                <span className="text-slate-400">{k}</span>
                <span className="font-medium text-right">{v}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500">After entering, cars follow the blue route to the Car Parking Area and motorcycles to the Motorcycle Parking Area. A slot in the correct area is assigned automatically.</p>
          <Link to="/app/rfid/monitor" className="text-sm font-medium text-[#2563EB] underline">Manual Access</Link>
        </div>
      </Modal>
    </section>
  );
}

// ------------------------------------------------------- regular user availability

type MySession = { transaction_id: number; plate_number: string; slot_code: string | null; parking_area: string | null; entry_datetime: string | null };

/** Where the signed-in member's vehicle is parked right now (nothing when not parked). */
function MyParkedVehicle() {
  const [sessions, setSessions] = useState<MySession[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => apiRequest<{ data: MySession[] }>('/api/parking/my-session'), []);
  useLiveLoad(load, ['parking'], mine => setSessions(mine.data), setError);
  return <>
    {error && <ErrorBox message={error} />}
    {sessions.map(s => (
      <Card key={s.transaction_id} className="p-5 flex flex-wrap items-center gap-4 border-[#2563EB]/30">
        <div className="w-14 h-14 rounded-2xl bg-[#2563EB]/10 flex items-center justify-center"><Car size={26} className="text-[#2563EB]" /></div>
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm text-slate-500">Your vehicle <span className="font-mono font-bold text-[#132A4A]">{s.plate_number}</span> is parked at</p>
          <p className="text-2xl font-bold text-[#132A4A]">{s.slot_code ?? '—'} <span className="text-base font-medium text-slate-500">· {s.parking_area}</span></p>
          <p className="text-xs text-slate-400">Since {formatDateTime(s.entry_datetime)}</p>
        </div>
      </Card>
    ))}
  </>;
}

// ----------------------------------------------------------------------------- page

export default function ParkingOperations() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const isRegularUser = ['student', 'faculty', 'employee'].includes(user?.role ?? '');
  const isAdmin = user?.role === 'admin';
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState('');
  const loadOverview = useCallback(() => isAdmin ? apiRequest<Overview>('/api/parking/overview') : Promise.resolve(null), [isAdmin]);
  usePolling(loadOverview, setOverview, setOverviewError, ['parking', 'violations'], isAdmin);

  return (
    <div className="animate-fadein">
      <PageHeader backToDashboard
        title={isAdmin ? 'Parking Monitoring' : 'Parking Information'}
        action={isAdmin ? <ParkingLayoutExport /> : undefined}
      />


      {isAdmin && <div className="space-y-6">
        {overview && <WrongSlotNotice count={overview.open_incidents} to="/app/reports?category=violations" />}
        {overview?.inside?.consistent === false && <Reconciliation inside={overview.inside} />}
        <ParkingAvailabilityMap audience="admin" inside={overview?.inside} />
        <ParkingByHour overview={overview} error={overviewError} />
      </div>}
      {/* Members: availability and the existing layout on one page (no separate tabs). */}
      {isRegularUser && pathname !== '/app/parking/availability' && <Navigate to="/app/parking/availability" replace />}
      {isRegularUser && <div className="space-y-5"><MyParkedVehicle /><ParkingAvailabilityMap audience="member" /></div>}
    </div>
  );
}
