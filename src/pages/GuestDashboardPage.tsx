import FileUpload, { IMAGE_ACCEPT } from '../components/FileUpload';
import '../styles/guest-portal.css';
import ParkingAvailabilityMap from '../components/ParkingAvailabilityMap';
import VisitorDocuments from '../components/VisitorDocuments';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DyciLogo } from '../components/Brand';
import { Shield, CarFront, ClipboardList, Info, CheckCircle2, Clock3, AlertCircle, QrCode, Bell, User, History, Plus, X, Maximize2, ArrowRight, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { Modal, Button, Card as SharedCard, PageHeader, StatCard } from '../components/ui';
import QrCodeImage from '../components/QrCode';
import { useDialogFocus } from '../components/useDialogFocus';
import { apiRequest, ApiError } from '../lib/apiClient';
import { useTopicVersion } from '../lib/liveSync';
import { CAMPUS_TIMEZONE, formatCampusDateTime } from '../lib/datetime';

// Guest (visitor) portal. Everything shown comes from the guest's own records
// in MySQL via /api/guest/*: profile, vehicles, visitor parking requests, the
// Visitor QR passes an Administrator issued, visits, and notifications.

type Section = 'overview' | 'request' | 'vehicles' | 'passes' | 'visits' | 'notifications' | 'profile' | 'parking';
type PassStatus = 'active' | 'scheduled' | 'used' | 'expired' | 'revoked' | 'legacy';

interface Pass {
  qr_pass_id: number;
  pass_code: string;
  status: PassStatus;
  request_id: number | null;
  visitor_name: string | null;
  plate_number: string | null;
  vehicle_type: string | null;
  valid_from: string | null;
  valid_until: string | null;
  use_count: number;
  max_uses: number;
  revoke_reason: string | null;
}

interface VisitorDriver { name: string; is_requester: boolean; license_reference: string | null; license_expiry: string | null; passenger_count: number; total_occupants?: number | null; identity_verified: boolean }

interface GuestRequest {
  documents?: { license_available: boolean; vehicle_available: boolean; registration_available?: boolean; reviewed_at: string | null };
  driver?: VisitorDriver | null;
  request_id: number;
  request_status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';
  display_status?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';
  purpose: string | null;
  valid_from: string | null;
  valid_until: string | null;
  window_ended: boolean;
  created_at: string | null;
  reviewed_at: string | null;
  review_remarks: string | null;
  plate_number: string | null;
  vehicle_type: string | null;
  area_name: string | null;
  pass: Pass | null;
}

interface Vehicle { vehicle_id: number; plate_number: string; make: string | null; model: string | null; color: string | null; type_name: string; area_name: string | null; inside: boolean }
interface VehicleType { vehicle_type_id: number; type_name: string; area_name: string }
interface Visit { transaction_id: number; ticket_number: string; status: string; plate_number: string; slot_code: string | null; area_name: string | null; entry_datetime: string | null; exit_datetime: string | null; duration_minutes: number | null }
interface Notice { notification_id: number; title: string; body: string; is_read: boolean; created_at: string | null }
interface Profile { user_code: string; email: string; full_name: string; first_name: string; middle_name: string | null; last_name: string; contact_number: string | null; affiliation: string | null; member_since: string | null }

const PASS_LABEL: Record<PassStatus, string> = { active: 'Active', scheduled: 'Not valid yet', used: 'Used', expired: 'Expired', revoked: 'Revoked', legacy: 'Not valid for entry' };
const PASS_TONE: Record<PassStatus, string> = {
  active: 'bg-green-100 text-green-700', scheduled: 'bg-blue-100 text-blue-700', used: 'bg-slate-100 text-slate-600',
  expired: 'bg-red-100 text-red-700', revoked: 'bg-red-100 text-red-700', legacy: 'bg-amber-100 text-amber-700',
};
const REQUEST_LABEL = { pending: 'Pending approval', approved: 'Approved', rejected: 'Not approved', cancelled: 'Cancelled', expired: 'Expired' } as const;

const SECTIONS: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <Shield size={18} /> },
  { id: 'request', label: 'New Request', icon: <ClipboardList size={18} /> },
  { id: 'passes', label: 'My QR Passes', icon: <QrCode size={18} /> },
  { id: 'vehicles', label: 'My Vehicles', icon: <CarFront size={18} /> },
  { id: 'parking', label: 'Parking Layout', icon: <MapPin size={18} /> },
  { id: 'visits', label: 'Visit History', icon: <History size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'profile', label: 'Profile', icon: <User size={18} /> },
];

/** Today's date in campus time, for the date picker minimum. */
function campusToday(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAMPUS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offsetDays * 86400000));
}

const inputBase = 'w-full rounded-xl border px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-500 bg-white';
const inputClass = (error?: string) => `${inputBase} ${error ? 'border-red-400' : 'border-slate-200'}`;

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600 mt-1">{message}</p> : null;
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <SharedCard className={`guest-panel p-5 sm:p-6 ${className}`}>{children}</SharedCard>;
}

function SectionTitle({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex items-center gap-3 mb-6">
      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">{icon}</div>
      <div><h2 className="text-lg font-bold text-[#132A4A]">{title}</h2>{subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}</div>
    </div>
  );
}

// ----------------------------------------------------------------- QR pass views

function PassCard({ pass, onOpen }: { pass: Pass; onOpen: () => void }) {
  const usable = pass.status === 'active' || pass.status === 'scheduled';
  return (
    <div className="rounded-xl border border-blue-100 bg-white overflow-hidden">
      <div className="bg-[#132A4A] text-white p-5 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-blue-200">PASS — Visitor QR Access Pass</p>
          <p className="text-lg font-bold mt-1">{pass.plate_number ?? '—'}</p>
          <p className="text-xs text-blue-200">{pass.vehicle_type}</p>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${PASS_TONE[pass.status]}`}>{PASS_LABEL[pass.status]}</span>
      </div>
      <div className="p-5 flex flex-col sm:flex-row gap-5 items-center">
        <button type="button" disabled={!usable} onClick={onOpen} className={`shrink-0 ${usable ? '' : 'opacity-40'}`} aria-label="Open QR pass full screen">
          <QrCodeImage value={pass.pass_code} size={160} />
        </button>
        <div className="text-sm space-y-1.5 w-full">
          <p><span className="text-slate-500">Valid from:</span> <span className="font-medium">{formatCampusDateTime(pass.valid_from)}</span></p>
          <p><span className="text-slate-500">Valid until:</span> <span className="font-medium">{formatCampusDateTime(pass.valid_until)}</span></p>
          <p><span className="text-slate-500">Uses:</span> <span className="font-medium">{pass.use_count} of {pass.max_uses}</span> <span className="text-xs text-slate-400">(one entry, one exit)</span></p>
          {pass.revoke_reason && <p className="text-red-600">Revoked: {pass.revoke_reason}</p>}
          <Button size="sm" disabled={!usable} variant={usable ? 'primary' : 'outline'} onClick={onOpen}><Maximize2 size={14} /> {pass.status === 'scheduled' ? 'View upcoming pass' : usable ? 'Show at the gate' : 'Pass unavailable'}</Button>
          {!usable && <p className="text-xs text-red-700">This pass is {PASS_LABEL[pass.status].toLowerCase()} and cannot be used for entry. If your vehicle is still inside, ask parking staff to verify and record its exit.</p>}
          {pass.status === 'scheduled' && <p className="text-xs text-amber-700">Not valid yet. Valid from {formatCampusDateTime(pass.valid_from)}.</p>}
        </div>
      </div>
    </div>
  );
}

/** Full-screen pass for showing on a phone at the Main Entrance / Exit. */
function FullScreenPass({ pass, name, onClose }: { pass: Pass; name: string; onClose: () => void }) {
  const dialogRef = useDialogFocus(true, onClose);
  const usable = pass.status === 'active' || pass.status === 'scheduled';
  return (
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-[60] bg-white flex flex-col items-center overflow-y-auto p-5" role="dialog" aria-modal="true" aria-label="Visitor QR pass">
      <div className="w-full max-w-sm flex items-center justify-between mb-4">
        <div className="flex items-center gap-2"><DyciLogo className="h-8" /><span className="font-bold text-[#132A4A]">PASS</span></div>
        <button type="button" onClick={onClose} className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center" aria-label="Close"><X size={20} /></button>
      </div>
      <p className="text-xs uppercase tracking-wide text-slate-500">Visitor QR Access Pass</p>
      <h2 className="text-2xl font-bold text-[#132A4A] text-center">{name}</h2>
      <p className="font-mono text-lg font-bold text-slate-700">{pass.plate_number}</p>
      <span className={`mt-2 text-sm font-semibold px-3 py-1 rounded-full ${PASS_TONE[pass.status]}`}>{PASS_LABEL[pass.status]}</span>
      <div className={`my-5 p-3 rounded-2xl border-4 ${usable ? 'border-green-400' : 'border-slate-200 opacity-40'}`}>
        <QrCodeImage value={pass.pass_code} size={Math.min(280, Math.round((typeof window !== 'undefined' ? window.innerWidth : 360) * 0.75))} />
      </div>
      <div className="w-full max-w-sm text-sm space-y-1.5 rounded-xl bg-slate-50 p-4">
        <p className="flex justify-between gap-3"><span className="text-slate-500">Valid from</span><span className="font-medium text-right">{formatCampusDateTime(pass.valid_from)}</span></p>
        <p className="flex justify-between gap-3"><span className="text-slate-500">Valid until</span><span className="font-medium text-right">{formatCampusDateTime(pass.valid_until)}</span></p>
        <p className="flex justify-between gap-3"><span className="text-slate-500">Uses</span><span className="font-medium">{pass.use_count} of {pass.max_uses}</span></p>
        <p className="pt-2 text-[11px] text-slate-400 break-all">Pass code: {pass.pass_code}</p>
      </div>
      <p className="text-xs text-slate-500 text-center mt-4 max-w-sm">{pass.status === 'scheduled' ? `Not valid yet. Present this pass from ${formatCampusDateTime(pass.valid_from)}.` : 'Show this QR code at the Main Entrance / Exit for one entry and one exit during its approved window. Turn up your screen brightness if needed.'}</p>
    </div>
  );
}

// ----------------------------------------------------------------- page

export default function GuestDashboardPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const route = useParams();
  const section: Section = SECTIONS.some(item => item.id === route.section) ? route.section as Section : 'overview';
  const setSection = (next: Section) => navigate(next === 'overview' ? '/guest-dashboard' : `/guest-dashboard/${next}`);
  const [documentRequest, setDocumentRequest] = useState<number | null>(null);
  const [requests, setRequests] = useState<GuestRequest[] | null>(null);
  const [passes, setPasses] = useState<Pass[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [types, setTypes] = useState<VehicleType[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadError, setLoadError] = useState('');
  const [flash, setFlash] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [openPass, setOpenPass] = useState<Pass | null>(null);

  const notify = (message: string, type: 'success' | 'error' = 'success') => {
    setFlash({ message, type });
    setTimeout(() => setFlash(null), type === 'error' ? 6000 : 4000);
  };

  const load = useCallback(async () => {
    try {
      const [r, p, v, h, n, pr] = await Promise.all([
        apiRequest<{ data: GuestRequest[] }>('/api/guest/requests'),
        apiRequest<{ data: Pass[] }>('/api/guest/passes'),
        apiRequest<{ data: Vehicle[]; vehicle_types: VehicleType[] }>('/api/guest/vehicles'),
        apiRequest<{ data: Visit[] }>('/api/guest/visits'),
        apiRequest<{ data: Notice[]; unread_count: number }>('/api/notifications'),
        apiRequest<Profile>('/api/guest/profile'),
      ]);
      setRequests(r.data);
      setPasses(p.data);
      setVehicles(v.data);
      setTypes(v.vehicle_types);
      setVisits(h.data);
      setNotices(n.data);
      setProfile(pr);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load your account.');
    }
  }, []);

  // Pick up approvals, gate activity and notifications without a manual refresh:
  // reloads when the guest's own records change (shared refresh, lib/liveSync).
  const version = useTopicVersion(['visitors', 'parking', 'notifications']);
  useEffect(() => { load(); }, [load, version]);


  const latest = requests?.[0] ?? null;
  const usablePasses = passes.filter(p => p.status === 'active' || p.status === 'scheduled');
  const name = profile?.full_name || user?.name || 'Guest';

  const navigation = SECTIONS.map(item => ({
    label: item.id === 'overview' ? 'Dashboard' : item.label,
    icon: item.icon,
    to: item.id === 'overview' ? '/guest-dashboard' : `/guest-dashboard/${item.id}`,
  }));
  return (
    <Layout navigation={navigation} profileTo="/guest-dashboard/profile" notificationsTo="/guest-dashboard/notifications">
      <div className="guest-portal animate-fadein">
        <PageHeader title={section === 'overview' ? 'Guest Dashboard' : SECTIONS.find(item => item.id === section)?.label ?? 'Guest Dashboard'} action={section === 'overview' ? <Button onClick={() => setSection('request')}><Plus size={16}/>New Visit Request</Button> : undefined}/>
        {section === 'overview' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
          <StatCard label="My Vehicles" value={requests === null ? '—' : vehicles.length} icon={<CarFront size={20}/>} color="blue"/>
          <StatCard label="QR Passes" value={requests === null ? '—' : usablePasses.length} icon={<QrCode size={20}/>} color="green" sub="Upcoming and active"/>
        </div>}
        {flash && <div role="status" className={`mb-5 rounded-xl border p-4 text-sm ${flash.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{flash.message}</div>}
        {loadError && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><p>{loadError}</p><Button variant="outline" onClick={load}>Try again</Button></div>}

        {section === 'overview' && (
          <div className="space-y-6">
            {usablePasses.length > 0 && (
              <Card>
                <SectionTitle icon={<QrCode size={22} />} title="Your visitor pass" subtitle="Scheduled passes can only be used during the approved visit window." />
                <div className="grid gap-4">{usablePasses.map(p => <PassCard key={p.qr_pass_id} pass={p} onOpen={() => setOpenPass(p)} />)}</div>
              </Card>
            )}
            {requests === null ? <Card><p role="status" className="text-sm text-slate-500">{loadError ? 'Requests unavailable. Use Try again to reload.' : 'Loading your requests…'}</p></Card> : !latest ? (
              <div className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 flex gap-3"><Info size={21} className="text-blue-700 shrink-0 mt-0.5" />
                <div><h2 className="font-semibold text-[#132A4A]">Approval is required</h2><p className="text-sm text-slate-600 mt-1">Submit a visit request to get started.</p>
                </div>
              </div>
            ) : (
              <Card>
                <div className="flex items-start gap-3 mb-5">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${(latest.display_status ?? latest.request_status) === 'approved' ? 'bg-green-100 text-green-700' : (latest.display_status ?? latest.request_status) === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                    {(latest.display_status ?? latest.request_status) === 'approved' ? <CheckCircle2 size={24} /> : (latest.display_status ?? latest.request_status) === 'pending' ? <Clock3 size={24} /> : <AlertCircle size={24} />}
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-[#132A4A]">Latest request #{latest.request_id}</h2>
                    <p className="text-sm text-slate-600 mt-1">Status: <span className={`font-semibold ${(latest.display_status ?? latest.request_status) === 'approved' ? 'text-green-700' : (latest.display_status ?? latest.request_status) === 'pending' ? 'text-amber-700' : 'text-red-700'}`}>{REQUEST_LABEL[latest.display_status ?? (latest.window_ended && ['pending', 'approved'].includes(latest.request_status) ? 'expired' : latest.request_status)]}</span></p>
                  </div>
                </div>
                {latest.documents && <button type="button" className="guest-text-button mb-4" onClick={() => setDocumentRequest(latest.request_id)}>View submitted documents<ArrowRight size={18}/></button>}
                {(latest.display_status ?? latest.request_status) === 'pending' && <p className="text-sm text-slate-600 mb-5">You will be notified when your request is reviewed.</p>}
                {latest.request_status === 'rejected' && latest.review_remarks && <p className="text-sm text-red-700 mb-5">Reason: {latest.review_remarks}</p>}
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Declared driver / passengers</p><p className="font-medium mt-1">{latest.driver ? `${latest.driver.name} · ${latest.driver.total_occupants ?? latest.driver.passenger_count + 1} occupant(s)` : 'Not provided on this older request'}</p>{latest.driver && <p className="text-xs mt-2">License {latest.driver.license_reference} · Expires {latest.driver.license_expiry}. Physical license check required at gate.</p>}</div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Purpose</p><p className="font-medium text-slate-800 mt-1">{latest.purpose}</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Vehicle</p><p className="font-medium text-slate-800 mt-1">{latest.vehicle_type} · {latest.plate_number}</p></div>
                  <div className="rounded-xl bg-slate-50 p-4 sm:col-span-2"><p className="text-slate-500">Visit schedule (Manila time)</p><p className="font-medium text-slate-800 mt-1">{formatCampusDateTime(latest.valid_from)} – {formatCampusDateTime(latest.valid_until)}</p></div>
                </div>
              </Card>
            )}
            {requests && requests.length > 1 && (
              <Card>
                <h3 className="font-semibold text-[#132A4A] mb-3">Request history</h3>
                <ul className="divide-y divide-slate-100">
                  {requests.slice(1).map(r => (
                    <li key={r.request_id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>#{r.request_id} · {r.plate_number} · {formatCampusDateTime(r.valid_from)}</span>
                      <span className="font-medium text-slate-600">{REQUEST_LABEL[r.display_status ?? (r.window_ended && ['pending', 'approved'].includes(r.request_status) ? 'expired' : r.request_status)]}{r.pass ? ` · pass ${PASS_LABEL[r.pass.status].toLowerCase()}` : ''}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}

        {section === 'parking' && <ParkingAvailabilityMap />}
        {section === 'request' && <RequestForm onSubmitted={message => { notify(message); load(); setSection('overview'); }} />}
        {section === 'vehicles' && <Vehicles vehicles={vehicles} types={types} onAdded={message => { notify(message); load(); }} />}

        {section === 'passes' && (
          <Card>
            <SectionTitle icon={<QrCode size={22} />} title="My QR Passes" subtitle="Each pass allows one entry and one exit during the approved visit." />
            {passes.length === 0 ? <p className="text-sm text-slate-500">No QR pass yet. A pass is issued when an Administrator approves your visitor parking request.</p> : (
              <div className="grid gap-4">{passes.map(p => <PassCard key={p.qr_pass_id} pass={p} onOpen={() => setOpenPass(p)} />)}</div>
            )}
          </Card>
        )}

        {section === 'visits' && (
          <Card>
            <SectionTitle icon={<History size={22} />} title="Visit History" subtitle="Your parking visits recorded at the Main Entrance / Exit." />
            {visits.length === 0 ? <p className="text-sm text-slate-500">No parking visits yet.</p> : (
              <ul className="space-y-3">
                {visits.map(v => (
                  <li key={v.transaction_id} className="rounded-xl border border-slate-100 p-4 text-sm grid sm:grid-cols-4 gap-2">
                    <div><p className="text-slate-500 text-xs">Vehicle</p><p className="font-mono font-semibold text-[#132A4A]">{v.plate_number}</p></div>
                    <div><p className="text-slate-500 text-xs">Slot</p><p className="font-medium">{v.slot_code ?? '—'} · {v.area_name}</p></div>
                    <div><p className="text-slate-500 text-xs">Entry / Exit</p><p>{formatCampusDateTime(v.entry_datetime)}<br />{v.exit_datetime ? formatCampusDateTime(v.exit_datetime) : <span className="text-amber-700 font-medium">Still parked</span>}</p></div>
                    <div><p className="text-slate-500 text-xs">Status</p><p className="font-medium capitalize">{v.status === 'active' ? 'Parked' : v.status.replace('_', ' ')}{v.duration_minutes != null ? ` · ${Math.floor(v.duration_minutes / 60)}h ${v.duration_minutes % 60}m` : ''}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {section === 'notifications' && <Notifications notices={notices} onChanged={load} />}
        {section === 'profile' && profile && <ProfileForm profile={profile} onSaved={async message => { await Promise.all([load(), refreshUser()]); notify(message); }} />}
      <Modal open={documentRequest !== null} onClose={() => setDocumentRequest(null)} title="Your submitted documents" size="lg">{documentRequest !== null && <VisitorDocuments requestId={documentRequest} registration={requests?.find(row => row.request_id === documentRequest)?.documents?.registration_available}/>}</Modal>

      {openPass && <FullScreenPass pass={openPass} name={name} onClose={() => setOpenPass(null)} />}

      </div>
    </Layout>
  );
}

// ----------------------------------------------------------------- request form

type UploadKind = 'license' | 'or' | 'cr';
type DriverRead = { name: string; license_reference: string; expiry_date: string };
type UploadState = { file: File; token?: string; fields?: DriverRead; error?: string };
type VehicleRead = { ready: boolean; problems: string[]; fields: {
  plate_number: string; make: string | null; model: string | null; vehicle_type: string;
  year_model: number | null; registration_valid_until: string;
} };

function RequestForm({ onSubmitted }: { onSubmitted: (message: string) => void }) {
  const [form, setForm] = useState({ visit_date: campusToday(), arrival_time: '', departure_time: '', purpose: '', visiting: '', passenger_count: '0' });
  const [self, setSelf] = useState(true);
  const [uploads, setUploads] = useState<Partial<Record<UploadKind, UploadState>>>({});
  const [vehicle, setVehicle] = useState<VehicleRead | null>(null);
  const [vehicleError, setVehicleError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submitLock = useRef(false);
  const reads = useRef<Partial<Record<UploadKind, AbortController>>>({});
  const orToken = uploads.or?.token;
  const crToken = uploads.cr?.token;
  const maxPassengers = self ? 99 : 98;
  const passengerCount = /^\d+$/.test(form.passenger_count) && Number(form.passenger_count) <= maxPassengers ? Number(form.passenger_count) : null;
  const license = uploads.license?.fields;
  const validForVisit = !form.visit_date || (!!license && license.expiry_date >= form.visit_date && !!vehicle && vehicle.fields.registration_valid_until >= form.visit_date);

  useEffect(() => {
    const activeReads = reads.current;
    return () => Object.values(activeReads).forEach(read => read.abort());
  }, []);

  useEffect(() => {
    if (!orToken || !crToken) return;
    const controller = new AbortController();
    apiRequest<VehicleRead>('/api/guest/request-documents/vehicle', {
      method: 'POST', body: { or_token: orToken, cr_token: crToken }, signal: controller.signal,
    }).then(result => { if (!controller.signal.aborted) setVehicle(result); }).catch(error => {
      if (!controller.signal.aborted) setVehicleError(error.message);
    });
    return () => controller.abort();
  }, [orToken, crToken]);

  function upload(kind: UploadKind, file: File | null) {
    reads.current[kind]?.abort();
    setErrors(previous => ({ ...previous, [kind]: '', vehicle_documents: '', submit: '' }));
    if (kind !== 'license') { setVehicle(null); setVehicleError(''); }
    setUploads(previous => ({ ...previous, [kind]: file ? { file } : undefined }));
    if (!file) return;
    const controller = new AbortController();
    reads.current[kind] = controller;
    const body = new FormData();
    body.append('file', file);
    if (kind === 'license') body.append('driver_is_requester', self ? '1' : '0');
    apiRequest<{ token: string; fields?: DriverRead }>('/api/guest/request-documents/' + kind, { method: 'POST', body, signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) setUploads(previous => ({ ...previous, [kind]: { file, ...result } }));
      }).catch(error => {
        if (!controller.signal.aborted) setUploads(previous => ({ ...previous, [kind]: { file, error: error.message } }));
      });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitLock.current || passengerCount === null || !vehicle?.ready || !validForVisit
      || !uploads.license?.token || !uploads.or?.token || !uploads.cr?.token) return;
    submitLock.current = true;
    setBusy(true);
    setErrors({});
    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => body.append(key, value));
      body.append('driver_is_requester', self ? '1' : '0');
      for (const kind of ['license', 'or', 'cr'] as const) {
        const document = uploads[kind]!;
        body.append(kind, document.file);
        body.append(kind + '_token', document.token!);
      }
      const response = await apiRequest<{ message: string }>('/api/guest/requests', { method: 'POST', body });
      onSubmitted(response.message);
    } catch (error) {
      const keyed = error instanceof ApiError ? error.fieldErrors : undefined;
      setErrors(keyed && Object.keys(keyed).length ? keyed
        : { submit: error instanceof Error ? error.message : 'Unable to submit the visit request.' });
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  function field(key: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) {
    return <label className="guest-field"><span>{label}</span><input required {...props} value={form[key]} disabled={busy}
      onChange={event => setForm(previous => ({ ...previous, [key]: event.target.value }))} aria-invalid={!!errors[key]} />
      <FieldError message={errors[key]} /></label>;
  }

  function documentField(kind: UploadKind, label: string) {
    const document = uploads[kind];
    const error = document?.error || errors[kind];
    const paired = kind === 'license' || vehicle?.ready;
    return <div key={kind}>
      <FileUpload key={kind === 'license' ? String(self) : kind} label={label} file={document?.file ?? null} error={error}
        onChange={file => upload(kind, file)} onError={message => { upload(kind, null); setErrors(previous => ({ ...previous, [kind]: message })); }}
        accept={IMAGE_ACCEPT} preview capture disabled={busy} />
      <p className="mt-2 text-sm font-medium text-slate-700" role="status">{error ? 'Needs Correction' : !document ? 'Not Uploaded'
        : !document.token ? 'Reading Document' : paired ? 'Validated' : vehicle && !vehicle.ready ? 'Needs Correction' : 'Read'}</p>
    </div>;
  }

  return <Card>
    <form onSubmit={submit} className="space-y-5">
      <div className="guest-form-grid">
        {field('purpose', 'Purpose of Visit', { maxLength: 150 })}
        {field('visiting', 'Person or Office to Visit', { maxLength: 90 })}
        {field('visit_date', 'Visit Date (Manila time)', { type: 'date', min: campusToday() })}
        {field('arrival_time', 'Expected Arrival', { type: 'time' })}
        {field('departure_time', 'Expected Departure', { type: 'time', 'aria-label': 'Expected Departure' })}
      </div>
      <fieldset disabled={busy} className="space-y-3">
        <legend className="font-semibold text-slate-800">Who will drive the vehicle?</legend>
        <div className="guest-driver-choice">
          {[{ value: true, text: 'I will drive the vehicle' }, { value: false, text: 'Another person will drive' }].map(option =>
            <label key={String(option.value)} className={self === option.value ? 'is-selected' : ''}>
              <input type="radio" name="driver_is_requester" checked={self === option.value} onChange={() => {
                upload('license', null); setSelf(option.value);
              }} />
              {option.value ? <User size={22}/> : <CarFront size={22}/>}<strong>{option.text}</strong>
            </label>)}
        </div>
      </fieldset>
      <div className="guest-form-grid">
        {field('passenger_count', 'Additional Passengers / Companions', { type: 'number', min: 0, max: maxPassengers, step: 1, inputMode: 'numeric' })}
        <div className="self-center text-sm text-slate-700">Total Occupants <strong className="ml-2">{passengerCount === null ? '\u2014' : passengerCount + (self ? 1 : 2)}</strong></div>
      </div>
      <div className="guest-form-grid">
        {documentField('license', self ? "Your Driver's License" : "Assigned Driver's License")}
        {documentField('or', 'Official Receipt (OR)')}
        {documentField('cr', 'Certificate of Registration (CR)')}
      </div>
      {orToken && crToken && !vehicle && !vehicleError && <p role="status" className="text-sm">Checking the OR and CR together...</p>}
      <FieldError message={vehicleError || vehicle?.problems.join(' ') || errors.vehicle_documents} />
      {!validForVisit && license && vehicle?.ready && <FieldError message="The license and registration must both remain valid through the visit date." />}
      {(license || vehicle?.ready) && <div className="guest-review-summary">
        <h3>Review your visit</h3>
        <dl>
          {form.purpose.trim() && <div><dt>Purpose</dt><dd>{form.purpose.trim()}</dd></div>}
          {form.visit_date && <div><dt>Visit Date</dt><dd>{form.visit_date}</dd></div>}
          {passengerCount !== null && <div><dt>Additional Passengers</dt><dd>{passengerCount}</dd></div>}
          {license && <><div><dt>{self ? 'Driver (you)' : 'Assigned Driver'}</dt><dd>{license.name}</dd></div><div><dt>License</dt><dd>{license.license_reference} / Expires {license.expiry_date}</dd></div></>}
          {vehicle?.ready && <><div><dt>Vehicle</dt><dd>{[vehicle.fields.make, vehicle.fields.model, vehicle.fields.year_model, vehicle.fields.vehicle_type].filter(Boolean).join(' ')}</dd></div>
            <div><dt>Plate Number</dt><dd>{vehicle.fields.plate_number}</dd></div>
            <div><dt>Registration Valid Through</dt><dd>{vehicle.fields.registration_valid_until}</dd></div></>}
        </dl>
      </div>}
      <p className="text-xs text-slate-600">PASS checks the information read from your documents. Visit approval and the gate identity check are separate.</p>
      <FieldError message={errors.submit || errors.plate_number || errors.vehicle_id || errors.visitor_id || errors.valid_from || errors.valid_until} />
      <Button type="submit" disabled={busy || !license || !vehicle?.ready || !validForVisit || passengerCount === null}>{busy ? 'Submitting...' : 'Submit Request'}</Button>
    </form>
  </Card>;
}

function Vehicles({ vehicles, types, onAdded }: { vehicles: Vehicle[]; types: VehicleType[]; onAdded: (message: string) => void }) {
  const empty = { plate_number: '', vehicle_type_id: '', make: '', model: '', color: '' };
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!form.plate_number.trim()) next.plate_number = 'Vehicle plate number is required.';
    if (!form.vehicle_type_id) next.vehicle_type_id = 'Please select a vehicle type.';
    setErrors(next);
    setError('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const r = await apiRequest<{ message: string }>('/api/guest/vehicles', { method: 'POST', body: { ...form, vehicle_type_id: Number(form.vehicle_type_id) } });
      setForm(empty);
      onAdded(r.message);
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors); setError(err.message); } else setError('The vehicle could not be registered.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle icon={<CarFront size={22} />} title="My Vehicles" subtitle="Vehicles you can choose when requesting visitor parking." />
        {vehicles.length === 0 ? <p className="text-sm text-slate-500">No vehicles registered yet.</p> : (
          <ul className="grid sm:grid-cols-2 gap-3">
            {vehicles.map(v => (
              <li key={v.vehicle_id} className="rounded-xl border border-slate-200 p-4">
                <p className="font-mono text-lg font-bold text-[#132A4A]">{v.plate_number}</p>
                <p className="text-sm text-slate-600">{v.type_name}{v.make ? ` · ${v.make} ${v.model ?? ''}` : ''}{v.color ? ` · ${v.color}` : ''}</p>
                <p className="text-xs text-slate-400 mt-1">Parks in: {v.area_name ?? '—'}{v.inside ? ' · currently inside' : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <form onSubmit={submit}>
        <Card>
          <h3 className="font-semibold text-[#132A4A] mb-4 flex items-center gap-2"><Plus size={16} /> Register a vehicle</h3>
          <p className="mb-5 text-sm text-slate-500">Enter your vehicle details manually. Attach a clear vehicle photo with a visible plate when submitting your visitor request for staff review.</p>
          <div className="grid sm:grid-cols-2 gap-5">
            <div><label className="block text-sm font-medium text-slate-700 mb-1.5">Plate number *</label><input aria-label="Plate number" value={form.plate_number} onChange={set('plate_number')} placeholder="e.g. ABC 1234" className={inputClass(errors.plate_number)} disabled={busy} /><FieldError message={errors.plate_number} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-1.5">Vehicle type *</label>
              <select aria-label="Vehicle type" value={form.vehicle_type_id} onChange={set('vehicle_type_id')} className={inputClass(errors.vehicle_type_id)} disabled={busy}>
                <option value="">Choose…</option>
                {types.map(t => <option key={t.vehicle_type_id} value={t.vehicle_type_id}>{t.type_name}</option>)}
              </select><FieldError message={errors.vehicle_type_id} />
            </div>
            <div><label htmlFor="guest-vehicle-make" className="block text-sm font-medium text-slate-700 mb-1.5">Make <span className="text-slate-400">(optional)</span></label><input id="guest-vehicle-make" value={form.make} onChange={set('make')} placeholder="e.g. Toyota" className={inputClass()} disabled={busy} /></div>
            <div><label htmlFor="guest-vehicle-model" className="block text-sm font-medium text-slate-700 mb-1.5">Model <span className="text-slate-400">(optional)</span></label><input id="guest-vehicle-model" value={form.model} onChange={set('model')} placeholder="e.g. Vios" className={inputClass()} disabled={busy} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-1.5">Color <span className="text-slate-400">(optional)</span></label><input aria-label="Color" value={form.color} onChange={set('color')} className={inputClass()} disabled={busy} /></div>
          </div>
          {error && <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3" role="alert">{error}</p>}
          <div className="mt-6 flex sm:justify-end"><button type="submit" disabled={busy} data-variant="primary" className="pass-button w-full sm:w-auto px-5 py-3 rounded-xl bg-[#132A4A] hover:bg-blue-900 text-white text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Register Vehicle'}</button></div>
        </Card>
      </form>
    </div>
  );
}

// ----------------------------------------------------------------- notifications

function Notifications({ notices, onChanged }: { notices: Notice[]; onChanged: () => void }) {
  const markAll = async () => { await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {}); onChanged(); };
  const markOne = async (id: number) => { await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {}); onChanged(); };
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle icon={<Bell size={22} />} title="Notifications" subtitle="Updates about your visitor parking requests." />
        {notices.some(n => !n.is_read) && <Button size="sm" variant="ghost" onClick={markAll}>Mark all as read</Button>}
      </div>
      {notices.length === 0 ? <p className="text-sm text-slate-500">No notifications yet.</p> : (
        <ul className="space-y-3">
          {notices.map(n => (
            <li key={n.notification_id} className={`rounded-xl border p-4 ${n.is_read ? 'border-slate-100 bg-white' : 'border-blue-200 bg-blue-50/60'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="font-semibold text-[#132A4A] text-sm">{n.title}</p>
                <span className="text-[11px] text-slate-400">{formatCampusDateTime(n.created_at)}</span>
              </div>
              <p className="text-sm text-slate-600 mt-1">{n.body}</p>
              {!n.is_read && <button type="button" onClick={() => markOne(n.notification_id)} className="mt-2 text-xs font-semibold text-blue-700 hover:underline">Mark as read</button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ----------------------------------------------------------------- profile

function ProfileForm({ profile, onSaved }: { profile: Profile; onSaved: (message: string) => Promise<void> }) {
  const [form, setForm] = useState({ first_name: profile.first_name, middle_name: profile.middle_name ?? '', last_name: profile.last_name, contact_number: profile.contact_number ?? '', affiliation: profile.affiliation ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError('');
    try {
      const r = await apiRequest<{ message: string }>('/api/guest/profile', { method: 'PATCH', body: form });
      await onSaved(r.message);
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors); setError(err.message); } else setError('Your profile could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <Card>
        <SectionTitle icon={<User size={22} />} title="Profile" subtitle={`Guest account ${profile.user_code}`} />
        <div className="grid sm:grid-cols-2 gap-5">
          {(['first_name', 'middle_name', 'last_name'] as const).map((key, i) => <div key={key}><label htmlFor={'profile-' + key} className="block text-sm font-medium text-slate-700 mb-1.5">{['First name *', 'Middle name (optional)', 'Last name *'][i]}</label><input id={'profile-' + key} autoComplete={['given-name', 'additional-name', 'family-name'][i]} maxLength={100} required={i !== 1} value={form[key]} onChange={set(key)} className={inputClass(errors[key])} disabled={busy} /><FieldError message={errors[key]} /></div>)}
          <div><label htmlFor="guest-profile-email" className="block text-sm font-medium text-slate-700 mb-1.5">Email address</label><input id="guest-profile-email" value={profile.email} disabled className={`${inputClass()} bg-slate-50 text-slate-500`} /><p className="text-xs text-slate-400 mt-1">Your sign-in email cannot be changed here.</p></div>
          <div><label htmlFor="guest-profile-contact" className="block text-sm font-medium text-slate-700 mb-1.5">Contact number *</label><input id="guest-profile-contact" aria-invalid={!!errors.contact_number} type="tel" value={form.contact_number} onChange={set('contact_number')} className={inputClass(errors.contact_number)} disabled={busy} /><FieldError message={errors.contact_number} /></div>
          <div className="sm:col-span-2"><label htmlFor="guest-profile-affiliation" className="block text-sm font-medium text-slate-700 mb-1.5">Company / affiliation <span className="text-slate-400">(optional)</span></label><input id="guest-profile-affiliation" value={form.affiliation} onChange={set('affiliation')} className={inputClass(errors.affiliation)} disabled={busy} /></div>
        </div>
        {error && <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3" role="alert">{error}</p>}
        <div className="mt-6 flex sm:justify-end"><button type="submit" disabled={busy} data-variant="primary" className="pass-button w-full sm:w-auto px-5 py-3 rounded-xl bg-[#132A4A] hover:bg-blue-900 text-white text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Save Profile'}</button></div>
        <p className="text-xs text-slate-400 mt-4">Member since {formatCampusDateTime(profile.member_since)}</p>
      </Card>
    </form>
  );
}
