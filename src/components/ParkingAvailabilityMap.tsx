import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Map as MapIcon, RefreshCw, ParkingSquare } from 'lucide-react';
import { Button, Card, Modal, StatCard } from './ui';
import ParkingMap from './ParkingMap';
import ParkingMeasurements from './ParkingMeasurements';
import ParkingMapView from './ParkingMapView';
import SelectedParkingStats from './SelectedParkingStats';
import type { MapData, MapSlot } from './ParkingMap';
import { proposedSlotSize, withProposedLayout } from './ParkingMap';
import { apiRequest } from '../lib/apiClient';
import { ageSensorAvailability, loadSensorSnapshot } from '../lib/sensorAvailability';
import { POLL_MS } from '../lib/liveSync';
import { formatCampusDateTime } from '../lib/datetime';

interface Figures { capacity: number; occupied: number; available: number; maintenance: number; sensor_unavailable?: number; unverified_occupied?: number }
interface AvailabilityMap extends MapData {
  areas: (Figures & { area_code: string; area_name: string })[];
  overall: Figures;
  generated_at: string;
}
const NO_CHANGES = new Set<number>();

/**
 * Signed-in, read-only map. Its API never returns another person's identity or visit.
 * Admin Parking Monitoring displays the current map selection's totals.
 */
export default function ParkingAvailabilityMap({ audience = 'visitor', inside }: {
  audience?: 'visitor' | 'member' | 'admin';
  inside?: { total: number; cars: number; motorcycles: number };
}) {
  const technical = audience === 'visitor';
  const admin = audience === 'admin';
  const [rawData, setData] = useState<AvailabilityMap | null>(null);
  const [clock, setClock] = useState(performance.now());
  const loadedAt = useRef(performance.now());
  const data = rawData ? ageSensorAvailability(rawData, clock - loadedAt.current) : null;
  useEffect(() => { const timer = setInterval(() => setClock(performance.now()), 1000); return () => clearInterval(timer); }, []);
  const [error, setError] = useState('');
  const [view, setView] = useState<'3d' | 'plan'>('plan');
  const [measurements, setMeasurements] = useState(false);
  const [focus, setFocus] = useState<{ code: string; key: number } | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const { value, requestStartedAt } = await loadSensorSnapshot(() => apiRequest<AvailabilityMap>('/api/parking/availability-map').then(withProposedLayout));
      if (mounted.current) { loadedAt.current = requestStartedAt; setClock(performance.now()); setData(value); setError(''); }
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'Unable to load availability.');
    } finally { inFlight.current = false; }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const tick = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => { mounted.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); };
  }, [refresh]);
  const selected = data?.slots.find(slot => slot.slot_id === selectedId);
  const choose = (slot: MapSlot) => setSelectedId(slot.slot_id);
  const unplaced = data?.slots.filter(slot => !slot.placed).length ?? 0;
  const scope = focus?.code ?? 'ALL';
  const stats = scope === 'ALL' ? data?.overall : data?.areas.find(area => area.area_code === scope);
  const unmappedSelection = admin && data?.slots.some(slot => !slot.placed && (scope === 'ALL' || slot.area_code === scope));
  return <div className="pass-parking-monitor space-y-5 min-w-0">
    {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      {data ? 'Showing the last loaded availability. ' : ''}{error}
      <Button size="sm" variant="outline" onClick={refresh} className="mt-2"><RefreshCw size={14} />Try again</Button>
    </div>}
    {!data && !error && <div role="status"><Card className="p-10 text-center text-slate-500">Loading parking layout…</Card></div>}
    {data && <>
      {audience !== 'admin' && <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <StatCard label="Available" value={data.overall.available} icon={<ParkingSquare size={18} />} color="green" />
        <StatCard label="Occupied" value={data.overall.occupied} icon={<ParkingSquare size={18} />} color="red" />
        <StatCard label="Configured Slots" value={data.overall.capacity} icon={<ParkingSquare size={18} />} color="sky" />
        <StatCard label="Maintenance" value={data.overall.maintenance} icon={<ParkingSquare size={18} />} color="amber" />
      </div>}
      {technical && !!(data.overall.sensor_unavailable || data.overall.unverified_occupied) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{data.overall.sensor_unavailable ?? 0} sensor slots are offline or uncertain; {data.overall.unverified_occupied ?? 0} have occupancy detected without a recorded slot assignment.</p>}
      <Card className="p-3 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Map view" className="inline-flex rounded-xl border border-slate-200 p-1 bg-slate-50">
            {(['3d', 'plan'] as const).map(mode => <button key={mode} type="button" aria-pressed={view === mode} onClick={() => setView(mode)} className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold ${view === mode ? 'bg-[#132A4A] text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}>
              {mode === '3d' ? <Box size={16} /> : <MapIcon size={16} />}{mode === '3d' ? '3D View' : 'Plan View'}
            </button>)}
          </div>
          <Button size="sm" variant="outline" onClick={refresh} className="ml-auto"><RefreshCw size={14} />Refresh</Button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Focus parking area">
          {[{area_code: 'ALL', area_name: 'Whole site'}, ...data.areas].map(area => <button key={area.area_code} type="button" onClick={() => setFocus({ code: area.area_code, key: Date.now() })}
            aria-pressed={admin ? scope === area.area_code : undefined}
            className={`min-h-10 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium ${admin && scope === area.area_code ? 'bg-[#132A4A] text-white' : 'text-[#132A4A] hover:bg-blue-50'}`}>{area.area_name}</button>)}
        </div>
        {admin && stats && <SelectedParkingStats audience="admin" scope={scope} stats={stats} inside={inside} />}
        {unmappedSelection && <p role="note" className="text-xs text-amber-800">Some configured slots are missing from the map. Verify their physical location before use.</p>}
        <div className="pass-parking-legend flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
          {[['#22C55E', 'Available'], ['#EF4444', 'Occupied'], ['#9CA3AF', 'Maintenance'], ['#F59E0B', technical ? 'Sensor uncertain' : 'Status unknown'], ['#FFFFFF', 'Unassigned painted bay']].map(([color, label]) => <span key={label} className="flex items-center gap-2"><i className="h-3 w-3 rounded border border-slate-300" style={{background: color}} />{label}</span>)}
        </div>
        {view === 'plan' ? <>
          {!admin && <Button size="sm" variant="outline" aria-pressed={measurements} onClick={() => setMeasurements(value => !value)}>{measurements ? 'Hide measurements' : 'Show measurements'}</Button>}
          <ParkingMap data={data} highlight={null} onSelect={choose} focusArea={focus} showMeasurements={!admin && measurements} />
          {!admin && measurements && <ParkingMeasurements geometry={data.geometry} slots={data.slots} />}
        </> : <ParkingMapView showDesignDetails={!admin} onUsePlan={() => setView('plan')} data={data} viewMode="3d" highlight={null} selectedId={selectedId} recent={NO_CHANGES} gateOnline={false} onSelect={choose} onGate={() => {}} focusArea={focus} />}
        {!admin && <p className="text-xs text-slate-500">Drag to move · pinch or use +/− to zoom · select a slot for availability.</p>}
        {technical && <p className="text-xs text-slate-500">Counts combine recorded slot assignments and fresh readings from mapped slot sensors. Offline or uncertain sensor slots are unavailable. A sensor detects occupancy, not vehicle identity. The parking layout is a proposal. Availability does not reserve a space.</p>}
        {technical && unplaced > 0 && <p className="text-xs text-slate-500">Totals include {unplaced} configured slots awaiting map positions. Only mapped bays appear on this layout.</p>}
        <p className="text-xs text-slate-400">Updated {formatCampusDateTime(data.generated_at)}{!admin && ` · Checks every ${POLL_MS / 1000} seconds while visible`}</p>
      </Card>
      {audience !== 'admin' && <div className="grid sm:grid-cols-2 gap-3">{data.areas.map(area => <Card key={area.area_code} className="p-4 flex items-center justify-between gap-3"><span className="text-sm font-semibold text-[#132A4A]">{area.area_name}</span><span className="text-sm text-slate-600"><strong className="text-green-700">{area.available}</strong> / {area.capacity} available</span></Card>)}</div>}
    </>}
    <Modal open={!!selected} onClose={() => setSelectedId(null)} title={`Slot ${selected?.slot_code ?? ''}`} size="sm">
      {selected && <div className="space-y-3 text-sm"><p className="font-semibold text-[#132A4A]">{selected.area_name}</p><p className="capitalize">{!technical ? (selected.status === 'unknown' ? 'Unavailable' : selected.status) : selected.status === 'unknown' ? 'Sensor offline or uncertain — unavailable for allocation' : selected.status === 'occupied' && selected.sensor?.state === 'occupied' ? 'Occupied (sensor detection does not verify vehicle identity)' : selected.status}</p>{!admin && <p><strong>Proposed bay size:</strong> {proposedSlotSize(data, selected.slot_code) ?? 'No measured position established for this code.'}</p>}{selected.accessible && <p>Accessible / PWD bay</p>}{data?.geometry.proposed_slot_codes?.includes(selected.slot_code) && <p className="text-amber-800">Proposed map position; campus confirmation is pending.</p>}{!admin && <p className="text-slate-500">Availability can change before you arrive. Follow the parking staff’s directions.</p>}<Button onClick={() => setSelectedId(null)}>Close</Button></div>}
    </Modal>
  </div>;
}
