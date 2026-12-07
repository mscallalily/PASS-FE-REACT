import { StaffParkingLayout } from './ParkingOperations';
import ParkingStaffCharts from '../../components/ParkingStaffCharts';
import ParkingStaffRecords, { type StaffRecordKind } from '../../components/ParkingStaffRecords';
import PersonalDashboard from '../../components/PersonalDashboard';
import AdminDashboardCharts from '../../components/AdminDashboardCharts';
import { jsonFetch } from '../../lib/http';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { StatCard, Card } from '../../components/ui';
import { Users, Car, CreditCard, UserCheck, AlertTriangle, TrendingUp, Activity, ArrowRight } from 'lucide-react';
import { formatCampusDate, formatCampusDateTime } from '../../lib/datetime';
import { apiRequest } from '../../lib/apiClient';
import { useLiveLoad, useLiveSync } from '../../lib/liveSync';


type DashboardSummary = {
  total_users: number;
  total_vehicles: number;
  total_rfid_tags: number;
  assigned_rfid_tags: number;
  available_rfid_tags: number;
  pending_registration_applications?: number;
  pending_approvals: number;
  pending_vehicle_authorizations: number;
};


type ParkingOccupancy = {
  zone_id: number;
  zone: string;
  capacity: number;
  occupied: number;
  available: number;
  maintenance?: number;
};

type DashboardData = {
  summary: DashboardSummary;
  today_activity: {
    entries: number;
    exits: number;
  };
  parking_occupancy: ParkingOccupancy[];
};




function AdminDashboard() {
  const [dashboardData, setDashboardData] =
    useState<DashboardData | null>(null);
    const [dashboardError, setDashboardError] = useState('');
    const [recentLogs, setRecentLogs] = useState<any[] | null>(null);
    const [recentLogsError, setRecentLogsError] = useState('');

  const loadDashboard = useCallback(() => apiRequest<DashboardData>('/api/admin/dashboard'), []);
  const loadLogs = useCallback(() => apiRequest<{ data: any[] }>('/api/admin/audit-logs?page=1'), []);
  useLiveLoad(loadDashboard, ['parking', 'vehicles', 'visitors'], data => setDashboardData(data), setDashboardError, true);
  useLiveLoad(loadLogs, ['parking', 'vehicles', 'visitors'], data => setRecentLogs((data.data ?? []).slice(0, 5)), setRecentLogsError, true);

  return (

    <div className="pass-dashboard animate-fadein space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#080677]">Administrative Dashboard</h1>
        <p className="text-sm text-slate-500 mt-1">System overview — {formatCampusDate(new Date(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
      </div>

      {/* Summary Cards */}
      {dashboardError && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {dashboardData ? 'Showing the last loaded figures. ' + dashboardError : dashboardError}
        </div>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-3 gap-4">
        <StatCard
          to="/app/users" label="Total Users"
          value={dashboardData ? String(dashboardData.summary.total_users) : '...'}
          icon={<Users size={20} />}
          color="blue"
          sub="Registered accounts"
        />

        <StatCard
          to="/app/users" label="Vehicles"
          value={dashboardData ? String(dashboardData.summary.total_vehicles) : '...'}
          icon={<Car size={20} />}
          color="sky"
          sub="Registered vehicles"
        />

        <StatCard
          to="/app/rfid" label="RFID Tags"
          value={dashboardData ? String(dashboardData.summary.total_rfid_tags) : '...'}
          icon={<CreditCard size={20} />}
          color="purple"
          sub={
            dashboardData
              ? `${dashboardData.summary.available_rfid_tags} available`
              : 'Loading RFID tags...'
          }
        />

      </div>

      <AdminDashboardCharts />

      {/* Recent Events + Quick Actions */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-6">
          <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-slate-700">Recent Administrative Activity</h3>
            <Link to="/app/audit" className="text-xs text-[#2563EB] hover:underline flex items-center gap-1">View audit log <ArrowRight size={12} /></Link>
          </div>
          <div className="space-y-3">
            {recentLogsError && <p role="alert" className="text-sm text-red-700">{recentLogsError}</p>}
            {recentLogs === null ? <p role="status" className="text-sm text-slate-500">{recentLogsError ? 'Administrative activity unavailable.' : 'Loading administrative activity…'}</p> : recentLogs.length === 0 ? <p className="text-sm text-slate-400">No administrative activity yet.</p> : recentLogs.map(event => (
              <div key={event.log_id} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50">
                <Activity size={18} className="text-blue-600 shrink-0 mt-1"/>
                <div className="min-w-0"><p className="text-sm font-medium text-slate-700 break-words">{event.action}</p><p className="text-xs text-slate-500">{event.actor_label || 'System'} · {formatCampusDateTime(event.created_at)}</p></div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6">
          <h3 className="font-semibold text-slate-700 mb-4">Quick Actions</h3>
          <div className="space-y-2.5">
            {[
              { label: 'Add User', to: '/app/users', icon: <Users size={16} /> },
              { label: 'Manage RFID Assignments', to: '/app/rfid', icon: <CreditCard size={16} /> },
              { label: 'View Reports', to: '/app/reports', icon: <Activity size={16} /> },
            ].map(a => (
              <Link key={a.label} to={a.to}
                className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#2563EB] transition-colors text-sm font-medium">
                {a.icon} {a.label}
              </Link>
            ))}
          </div>
        </Card>
      </div>

    </div>
  );
}

function UserDashboard() {
  return <PersonalDashboard />;
}

// ============================================
// PARKING STAFF DASHBOARD
// ============================================


interface ActivityRow {
  kind: 'access' | 'incident';
  id: string;
  at: string | null;
  direction?: 'in' | 'out';
  access_method?: 'rfid' | 'qr' | 'manual';
  result: string;
  reason: string | null;
  plate_number: string | null;
  category?: string | null;
  slot_code: string | null;
  staff_override?: boolean;
  source?: string | null;
}

interface ParkingDashboardData {
  today: { entries: number; exits: number; denied: number; by_method: Record<'rfid' | 'qr' | 'manual', number>; by_category: Record<'student' | 'faculty' | 'employee' | 'visitor', number> };
  active_visitors: number;
  recent_activity: ActivityRow[];
  campus_date: string;
}

const METHOD_NAME = { rfid: 'RFID', qr: 'Visitor QR', manual: 'Staff override' } as const;

function activityLabel(a: ActivityRow) {
  if (a.kind === 'incident') return { tag: 'WRONG SLOT', tone: 'bg-amber-100 text-amber-800', text: a.reason ?? 'Wrong-slot incident' };
  const method = a.access_method ? METHOD_NAME[a.access_method] : '';
  const what = a.direction === 'out' ? 'exit' : 'entry';
  if (a.result === 'denied') return { tag: 'DENIED', tone: 'bg-red-100 text-red-700', text: `${method} ${what} denied: ${a.reason ?? ''}` };
  return {
    tag: a.direction === 'out' ? 'EXIT' : 'ENTRY',
    tone: a.direction === 'out' ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700',
    text: `${method} ${what}${a.slot_code ? ` · slot ${a.slot_code}` : ''}${a.staff_override ? ' · staff override' : ''}`,
  };
}

function ParkingStaffDashboard() {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const highlight = typeof state?.slotCode === 'string' ? state.slotCode : null;
  const [dashboard, setDashboard] = useState<ParkingDashboardData | null>(null);
  const [recordKind, setRecordKind] = useState<StaffRecordKind | null>(null);
  const [recordTotal, setRecordTotal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const { offline } = useLiveSync();

  const load = useCallback(() => apiRequest<ParkingDashboardData>('/api/parking/dashboard'), []);
  useLiveLoad(load, ['parking', 'violations'], setDashboard, setError, true);

  const d = dashboard;
  const count = (kind: StaffRecordKind, total: number | undefined) =>
    recordKind === kind && recordTotal !== null ? recordTotal : total ?? '...';
  const openRecords = (kind: StaffRecordKind) => { setRecordTotal(null); setRecordKind(kind); };

  return (
    <div className="pass-dashboard animate-fadein space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#080677]">Parking Staff Dashboard</h1>
        {d && <p className="text-sm text-slate-500 mt-1">{d.campus_date} (Manila time)</p>}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-600">{d ? `Showing the last loaded figures. ${error}` : `Unable to load dashboard: ${error}`}</p>
        </div>
      )}
      {offline && !error && d && <p className="text-xs text-amber-700">Connection lost; figures will update when the server is reachable again.</p>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard onClick={() => openRecords('entries')} label="Today's Entries" value={count('entries', d?.today.entries)} icon={<TrendingUp size={20} />} color="green"
          sub={d ? `${d.today.by_method.rfid} RFID · ${d.today.by_method.qr} QR · ${d.today.by_method.manual} override` : undefined} />
        <StatCard onClick={() => openRecords('exits')} label="Today's Exits" value={count('exits', d?.today.exits)} icon={<Activity size={20} />} color="blue" />
        <StatCard onClick={() => openRecords('denied')} label="Denied Access" value={count('denied', d?.today.denied)} icon={<AlertTriangle size={20} />} color="red" sub="today" />
        <StatCard onClick={() => openRecords('visitors')} label="Active Visitors" value={count('visitors', d?.active_visitors)} icon={<UserCheck size={20} />} color="sky" sub="visitors parked now" />
      </div>

      <StaffParkingLayout highlight={highlight} onHighlight={() => navigate(pathname, { replace: true })} />
      <ParkingStaffCharts />
      {recordKind && <ParkingStaffRecords key={recordKind} kind={recordKind} onTotal={setRecordTotal} onClose={() => setRecordKind(null)} />}

      <div>
        <Card className="p-6">
          <h3 className="font-semibold text-slate-700 mb-4">Recent Activity</h3>
          {!d ? <p className="text-sm text-slate-400">Loading activity…</p> : d.recent_activity.length === 0 ? (
            <p className="text-sm text-slate-400">No gate activity yet.</p>
          ) : (
            <ul className="space-y-2">
              {d.recent_activity.slice(0, 8).map(a => {
                const l = activityLabel(a);
                return (
                  <li key={a.id} className="flex items-start gap-3 py-2 border-b border-slate-100 last:border-0">
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full shrink-0 ${l.tone}`}>{l.tag}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-700 truncate"><span className="font-mono font-semibold text-[#080677]">{a.plate_number ?? 'Unknown'}</span>{a.category ? <span className="text-xs text-slate-400 capitalize"> · {a.category}</span> : null}</p>
                      <p className="text-xs text-slate-500 truncate">{l.text}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">{formatCampusDateTime(a.at, { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' })}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
export default function Dashboard() {
  const { user } = useAuth();
  const role = user?.role;
  if (role === 'admin') return <AdminDashboard />;
  if (role === 'parking_staff') return <ParkingStaffDashboard />;
  return <UserDashboard />;
}
