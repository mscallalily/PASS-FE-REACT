import { DocumentReadQueue } from '../lib/documentReadQueue';
import FileUpload, { IMAGE_ACCEPT } from '../components/FileUpload';
import '../styles/guest-portal.css';
import ParkingAvailabilityMap from '../components/ParkingAvailabilityMap';
import VisitorDocuments from '../components/VisitorDocuments';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DyciLogo } from '../components/Brand';
import { Shield, ClipboardList, CheckCircle2, Clock3, AlertCircle, QrCode, Bell, User, History, Plus, X, Maximize2, ArrowRight, MapPin, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { Modal, Button, Card as SharedCard, Input, MobileInput, PageHeader, StatCard } from '../components/ui';
import QrCodeImage from '../components/QrCode';
import { useDialogFocus } from '../components/useDialogFocus';
import { apiRequest, apiBlob, ApiError } from '../lib/apiClient';
import ImageZoom from '../components/ImageZoom';
import { useTopicVersion } from '../lib/liveSync';
import { CAMPUS_TIMEZONE, formatCampusDateTime } from '../lib/datetime';

// Guest (visitor) portal. Everything shown comes from the guest's own records
// in MySQL via /api/guest/*: profile, vehicles, visitor parking requests, the
// Visitor QR passes Parking Staff issued, visits, and notifications.

type Section = 'overview' | 'request' | 'passes' | 'visits' | 'notifications' | 'profile' | 'parking';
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

interface Visit { transaction_id: number; ticket_number: string; status: string; plate_number: string; slot_code: string | null; area_name: string | null; entry_datetime: string | null; exit_datetime: string | null; duration_minutes: number | null }
interface Notice { notification_id: number; title: string; body: string; is_read: boolean; created_at: string | null }
interface Profile { user_code: string; email: string; full_name: string; first_name: string; middle_name: string | null; last_name: string; contact_number: string | null; affiliation: string | null; member_since: string | null }

const PASS_LABEL: Record<PassStatus, string> = { active: 'Active', scheduled: 'Not valid yet', used: 'Used', expired: 'Expired', revoked: 'Revoked', legacy: 'Not valid for entry' };
const PASS_TONE: Record<PassStatus, string> = {
  active: 'bg-green-100 text-green-700', scheduled: 'bg-blue-100 text-blue-700', used: 'bg-slate-100 text-slate-600',
  expired: 'bg-red-100 text-red-700', revoked: 'bg-red-100 text-red-700', legacy: 'bg-amber-100 text-amber-700',
};
const REQUEST_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', expired: 'Expired' } as const;

const SECTIONS: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <Shield size={18} /> },
  { id: 'request', label: 'New Request', icon: <ClipboardList size={18} /> },
  { id: 'passes', label: 'My QR Passes', icon: <QrCode size={18} /> },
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
      <div><h2 className="text-lg font-bold text-[#080677]">{title}</h2>{subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}</div>
    </div>
  );
}

// ----------------------------------------------------------------- QR pass views

function PassCard({ pass, onOpen }: { pass: Pass; onOpen: () => void }) {
  const usable = pass.status === 'active' || pass.status === 'scheduled';
  return (
    <div className="rounded-xl border border-blue-100 bg-white overflow-hidden">
      <div className="bg-[#080677] text-white p-5 flex items-start justify-between gap-3">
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
        <div className="flex items-center gap-2"><DyciLogo className="h-8" /><span className="font-bold text-[#080677]">PASS</span></div>
        <button type="button" onClick={onClose} className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center" aria-label="Close"><X size={20} /></button>
      </div>
      <p className="text-xs uppercase tracking-wide text-slate-500">Visitor QR Access Pass</p>
      <h2 className="text-2xl font-bold text-[#080677] text-center">{name}</h2>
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
      const [r, p, h, n, pr] = await Promise.all([
        apiRequest<{ data: GuestRequest[] }>('/api/guest/requests'),
        apiRequest<{ data: Pass[] }>('/api/guest/passes'),
        apiRequest<{ data: Visit[] }>('/api/guest/visits'),
        apiRequest<{ data: Notice[]; unread_count: number }>('/api/notifications'),
        apiRequest<Profile>('/api/guest/profile'),
      ]);
      setRequests(r.data);
      setPasses(p.data);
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
          <StatCard label="Visit Requests" value={requests?.length ?? 0} icon={<ClipboardList size={20}/>} color="blue"/>
          <StatCard label="QR Passes" value={usablePasses.length} icon={<QrCode size={20}/>} color="green" sub="Upcoming and active"/>
        </div>}
        {flash && <div role="status" className={`mb-5 rounded-xl border p-4 text-sm ${flash.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{flash.message}</div>}
        {loadError && <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</div>}

        {section === 'overview' && (
          <div className="space-y-6">
            {usablePasses.length > 0 && (
              <Card>
                <SectionTitle icon={<QrCode size={22} />} title="Your visitor pass" subtitle="Scheduled passes can only be used during the approved visit window." />
                <div className="grid gap-4">{usablePasses.map(p => <PassCard key={p.qr_pass_id} pass={p} onOpen={() => setOpenPass(p)} />)}</div>
              </Card>
            )}
            {requests === null ? <Card><p className="text-sm text-slate-400">Loading your requests…</p></Card> : !latest ? (
              <Card><p className="text-sm text-slate-600">No visit requests yet. Submit a visit request to get started.</p></Card>
            ) : (
              <Card>
                <div className="flex items-start gap-3 mb-5">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${(latest.display_status ?? latest.request_status) === 'approved' ? 'bg-green-100 text-green-700' : (latest.display_status ?? latest.request_status) === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                    {(latest.display_status ?? latest.request_status) === 'approved' ? <CheckCircle2 size={24} /> : (latest.display_status ?? latest.request_status) === 'pending' ? <Clock3 size={24} /> : <AlertCircle size={24} />}
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-[#080677]">Latest request #{latest.request_id}</h2>
                    <p className="text-sm text-slate-600 mt-1">Status: <span className={`font-semibold ${(latest.display_status ?? latest.request_status) === 'approved' ? 'text-green-700' : (latest.display_status ?? latest.request_status) === 'pending' ? 'text-amber-700' : 'text-red-700'}`}>{REQUEST_LABEL[latest.display_status ?? (latest.window_ended && ['pending', 'approved'].includes(latest.request_status) ? 'expired' : latest.request_status)]}</span></p>
                  </div>
                </div>
                {latest.documents && <button type="button" className="guest-text-button mb-4" onClick={() => setDocumentRequest(latest.request_id)}>View submitted documents<ArrowRight size={18}/></button>}
                {(latest.display_status ?? latest.request_status) === 'pending' && <p className="text-sm text-slate-600 mb-5">Awaiting Parking Staff approval.</p>}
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
                <h3 className="font-semibold text-[#080677] mb-3">Request history</h3>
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

        {section === 'passes' && (
          <Card>
            <SectionTitle icon={<QrCode size={22} />} title="My QR Passes" subtitle="Each pass allows one entry and one exit during the approved visit." />
            {passes.length === 0 ? <p className="text-sm text-slate-500">No QR pass yet. A pass is issued when Parking Staff approve your visitor parking request.</p> : (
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
                    <div><p className="text-slate-500 text-xs">Vehicle</p><p className="font-mono font-semibold text-[#080677]">{v.plate_number}</p></div>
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
        {section === 'profile' && profile && <VisitorProfile profile={profile} onSaved={async message => { await Promise.all([load(), refreshUser()]); notify(message); }} />}
      <Modal open={documentRequest !== null} onClose={() => setDocumentRequest(null)} title="Your submitted documents" size="lg">{documentRequest !== null && <VisitorDocuments requestId={documentRequest} registration={requests?.find(row => row.request_id === documentRequest)?.documents?.registration_available}/>}</Modal>

      {openPass && <FullScreenPass pass={openPass} name={name} onClose={() => setOpenPass(null)} />}

      </div>
    </Layout>
  );
}

// ----------------------------------------------------------------- request form

type UploadKind = 'license' | 'or' | 'cr';
type DriverRead = { name: string; license_reference: string; expiry_date: string };
type UploadState = { state?: 'queued' | 'reading'; serviceError?: boolean; file: File; token?: string; fields?: DriverRead; error?: string };
type VehicleRead = { ready: boolean; problems: string[]; fields: {
  plate_number: string; make: string | null; model: string | null; vehicle_type: string;
  year_model: number | null; registration_valid_until: string;
} };

interface SavedLicense { source: number; name: string; license_reference: string | null; expiry_date: string; problem: string | null }
interface SavedVehicle { vehicle_id: number; source: number; plate_number: string; make: string | null; model: string | null; vehicle_type: string | null; type_available: boolean; registration_valid_until: string; missing: { or: boolean; cr: boolean } }
interface SavedDocuments { personal_license: SavedLicense | null; drivers: SavedLicense[]; vehicles: SavedVehicle[] }

const Required = () => <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>;
const vehicleName = (v: SavedVehicle) => [v.make, v.model, v.plate_number].filter(Boolean).join(' · ');

/** A saved document photo from one of the visitor's own requests, fetched privately only when opened. */
function SavedDocumentButton({ requestId, kind, label }: { requestId: number; kind: UploadKind; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const view = async () => {
    setOpen(true);
    if (url) return;
    try { setUrl(URL.createObjectURL(await apiBlob(`/api/guest/requests/${requestId}/documents/${kind}`))); setError(''); }
    catch (err) { setError(err instanceof Error ? err.message : 'The document could not be opened.'); }
  };
  return <>
    <button type="button" onClick={view} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#080677] hover:bg-blue-50"><Maximize2 size={12} aria-hidden="true" />View {label}</button>
    <Modal open={open} onClose={() => setOpen(false)} title={label} size="xl">
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : url ? <ImageZoom src={url} alt={label} /> : <p role="status" className="text-sm text-slate-600">Loading…</p>}
    </Modal>
  </>;
}

function LicenseSummary({ license, visitDate, title, action }: { license: SavedLicense; visitDate: string; title: string; action?: React.ReactNode }) {
  const expired = !!visitDate && license.expiry_date < visitDate;
  return <div className="guest-saved-summary" aria-label={title}>
    <dl>
      <div><dt>{title}</dt><dd>{license.name}</dd></div>
      <div><dt>License No.</dt><dd>{license.license_reference ?? '—'}</dd></div>
      <div><dt>Expires</dt><dd>{license.expiry_date}</dd></div>
      <div><dt>Status</dt><dd className={license.problem || expired ? 'text-red-700 font-semibold' : 'text-emerald-700 font-semibold'}>{license.problem ? 'Needs replacement' : expired ? 'Expires before the visit' : 'Valid'}</dd></div>
    </dl>
    <div className="flex flex-wrap gap-2"><SavedDocumentButton requestId={license.source} kind="license" label="Driver's License" />{action}</div>
  </div>;
}

function RequestForm({ onSubmitted }: { onSubmitted: (message: string) => void }) {
  const [form, setForm] = useState({ visit_date: campusToday(), purpose: '', visiting: '', passenger_count: '0' });
  const [self, setSelf] = useState(true);
  const [saved, setSaved] = useState<SavedDocuments | null>(null);
  const [savedError, setSavedError] = useState('');
  const [replaceLicense, setReplaceLicense] = useState(false);
  const [driverSource, setDriverSource] = useState<'saved' | 'upload'>('upload');
  const [savedDriver, setSavedDriver] = useState('');
  const [vehicleSource, setVehicleSource] = useState<'saved' | 'upload'>('upload');
  const [savedVehicleId, setSavedVehicleId] = useState('');
  const [uploads, setUploads] = useState<Partial<Record<UploadKind, UploadState>>>({});
  const [vehicle, setVehicle] = useState<VehicleRead | null>(null);
  const [vehicleError, setVehicleError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submitLock = useRef(false);
  const reads = useRef<Partial<Record<UploadKind, AbortController>>>({});
  const [readQueue] = useState(() => new DocumentReadQueue());
  const date = form.visit_date;
  const maxPassengers = self ? 99 : 98;
  const passengerCount = /^\d+$/.test(form.passenger_count) && Number(form.passenger_count) <= maxPassengers ? Number(form.passenger_count) : null;

  useEffect(() => {
    apiRequest<SavedDocuments>('/api/guest/saved-documents').then(result => {
      setSaved(result);
      if (result.drivers.length) { setDriverSource('saved'); if (result.drivers.length === 1) setSavedDriver(String(result.drivers[0].source)); }
      if (result.vehicles.length) { setVehicleSource('saved'); if (result.vehicles.length === 1) setSavedVehicleId(String(result.vehicles[0].vehicle_id)); }
    }).catch(error => { setSaved({ personal_license: null, drivers: [], vehicles: [] }); setSavedError(error instanceof Error ? error.message : 'Saved documents could not be loaded.'); });
    const activeReads = reads.current;
    return () => Object.values(activeReads).forEach(read => read.abort());
  }, []);

  // Driver: the current personal license is used automatically; otherwise (or on Replace License) an upload is required.
  const personal = saved?.personal_license ?? null;
  const personalUsable = !!personal && !personal.problem && (!date || personal.expiry_date >= date);
  const chosenDriver = saved?.drivers.find(driver => String(driver.source) === savedDriver) ?? null;
  const licenseMode: 'saved' | 'upload' = self ? (personalUsable && !replaceLicense ? 'saved' : 'upload') : saved?.drivers.length ? driverSource : 'upload';
  const uploadedLicense = uploads.license?.fields;
  const licenseReady = licenseMode === 'saved'
    ? (self ? personalUsable : !!chosenDriver && !chosenDriver.problem && (!date || chosenDriver.expiry_date >= date))
    : !!uploadedLicense && (!date || uploadedLicense.expiry_date >= date);
  const driverDetails = licenseMode === 'saved' ? (self ? personal : chosenDriver) : uploadedLicense
    ? { name: uploadedLicense.name, license_reference: uploadedLicense.license_reference, expiry_date: uploadedLicense.expiry_date } : null;

  // Vehicle: a saved vehicle is used as is; an expired or missing OR or CR is replaced on its own.
  const mode: 'saved' | 'upload' = saved?.vehicles.length ? vehicleSource : 'upload';
  const chosenVehicle = mode === 'saved' ? saved?.vehicles.find(v => String(v.vehicle_id) === savedVehicleId) ?? null : null;
  const needs = mode === 'upload' ? { or: true, cr: true } : chosenVehicle
    ? { or: chosenVehicle.missing.or || (!!date && chosenVehicle.registration_valid_until < date), cr: chosenVehicle.missing.cr } : { or: false, cr: false };
  const replacing = needs.or || needs.cr;
  const orToken = needs.or ? uploads.or?.token : undefined;
  const crToken = needs.cr ? uploads.cr?.token : undefined;
  const tokensReady = (!needs.or || !!orToken) && (!needs.cr || !!crToken);
  const vehicleReady = mode === 'saved' && chosenVehicle && !replacing
    ? chosenVehicle.type_available
    : !!vehicle?.ready && (!date || vehicle.fields.registration_valid_until >= date);

  useEffect(() => {
    setVehicle(null); setVehicleError('');
    if (!replacing || !tokensReady || (mode === 'saved' && !chosenVehicle)) return;
    const controller = new AbortController();
    readQueue.run(() => apiRequest<VehicleRead>('/api/guest/request-documents/vehicle', {
      method: 'POST', body: { saved_vehicle_id: chosenVehicle?.vehicle_id ?? null, or_token: orToken ?? null, cr_token: crToken ?? null }, signal: controller.signal,
    }), controller.signal).then(result => { if (!controller.signal.aborted) setVehicle(result); }).catch(error => {
      if (!controller.signal.aborted) setVehicleError(error.message);
    });
    return () => controller.abort();
  }, [replacing, tokensReady, mode, chosenVehicle, orToken, crToken, readQueue]);

  function upload(kind: UploadKind, file: File | null) {
    reads.current[kind]?.abort();
    setErrors(previous => ({ ...previous, [kind]: '', vehicle_documents: '', submit: '' }));
    setUploads(previous => ({ ...previous, [kind]: file ? { file, state: 'queued' } : undefined }));
    if (!file) return;
    const controller = new AbortController();
    reads.current[kind] = controller;
    const body = new FormData();
    body.append('file', file);
    if (kind === 'license') body.append('driver_is_requester', self ? '1' : '0');
    readQueue.run(() => {
      setUploads(previous => ({ ...previous, [kind]: { file, state: 'reading' } }));
      return apiRequest<{ token: string; fields?: DriverRead }>('/api/guest/request-documents/' + kind, { method: 'POST', body, signal: controller.signal });
    }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setUploads(previous => ({ ...previous, [kind]: { file, ...result } }));
      }).catch(error => {
        if (!controller.signal.aborted) setUploads(previous => ({ ...previous, [kind]: { file, serviceError: error instanceof ApiError && [0, 408, 429, 502, 503, 504].includes(error.status), error: error instanceof ApiError && [0, 408, 429, 502, 503, 504].includes(error.status)
          ? 'The document reader is busy or timed out. Retry this photo; your other documents are kept.' : error.message } }));
      });
  }

  // Changing the driver never clears vehicle documents, and changing the vehicle never clears the license.
  const chooseDriver = (value: string) => { upload('license', null); setReplaceLicense(false); setSelf(value === 'self'); };
  const chooseVehicle = (source: 'saved' | 'upload', id = savedVehicleId) => { upload('or', null); upload('cr', null); setVehicleSource(source); setSavedVehicleId(id); };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitLock.current || passengerCount === null || !licenseReady || !vehicleReady || saved === null) return;
    submitLock.current = true;
    setBusy(true);
    setErrors({});
    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => body.append(key, value));
      body.append('driver_is_requester', self ? '1' : '0');
      body.append('license_source', licenseMode);
      if (licenseMode === 'saved' && !self) body.append('saved_driver', savedDriver);
      body.append('vehicle_source', mode);
      if (mode === 'saved') body.append('saved_vehicle_id', savedVehicleId);
      const files: UploadKind[] = [...(licenseMode === 'upload' ? ['license' as const] : []), ...(needs.or ? ['or' as const] : []), ...(needs.cr ? ['cr' as const] : [])];
      for (const kind of files) {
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
    return <label className="guest-field"><span>{label}<Required /></span><input required {...props} value={form[key]} disabled={busy}
      onChange={event => setForm(previous => ({ ...previous, [key]: event.target.value }))} aria-invalid={!!errors[key]} />
      <FieldError message={errors[key]} /></label>;
  }

  function select(id: string, label: string, value: string, onChange: (value: string) => void, options: [string, string, boolean?][], error?: string) {
    return <label className="guest-field" htmlFor={id}><span>{label}<Required /></span>
      <select id={id} required value={value} disabled={busy} onChange={event => onChange(event.target.value)} aria-invalid={!!error}>
        {options.map(([optionValue, text, disabled]) => <option key={optionValue} value={optionValue} disabled={disabled}>{text}</option>)}
      </select><FieldError message={error} /></label>;
  }

  function documentField(kind: UploadKind, label: string) {
    const document = uploads[kind];
    const error = document?.error || errors[kind];
    const paired = kind === 'license' || vehicle?.ready;
    return <div key={kind}>
      <FileUpload key={kind === 'license' ? String(self) : kind} label={label} required file={document?.file ?? null} error={error}
        onChange={file => upload(kind, file)} onError={message => { upload(kind, null); setErrors(previous => ({ ...previous, [kind]: message })); }}
        accept={IMAGE_ACCEPT} preview viewer capture disabled={busy} />
      <p className="mt-1 text-xs font-medium text-slate-700" role="status">{error ? document?.serviceError ? 'Reader unavailable — retry this photo' : 'Needs Correction' : !document ? 'Not Uploaded'
        : !document.token ? document.state === 'queued' ? 'Queued — waiting for the previous document' : 'Reading Document' : paired ? 'Validated' : vehicle && !vehicle.ready ? 'Needs Correction' : 'Read'}</p>
      {kind !== 'license' && <p className="mt-1 text-xs text-slate-500">Show the whole page, crop extra background, and keep the plate and registration dates in focus without flash glare.</p>}
      {document && (document.error || (kind !== 'license' && document.token && vehicle && !vehicle.ready)) && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => upload(kind, document.file)}>Retry this photo</Button>}
    </div>;
  }

  const drivers = saved?.drivers ?? [];
  const vehicles = saved?.vehicles ?? [];
  return <Card>
    <form onSubmit={submit} className="guest-compact max-w-4xl space-y-5" noValidate={false}>
      <section className="guest-form-section" aria-labelledby="visit-details">
        <h3 id="visit-details">Visit details</h3>
        <div className="guest-form-grid">
          {field('purpose', 'Purpose of Visit', { maxLength: 150 })}
          {field('visiting', 'Person or Office to Visit', { maxLength: 90 })}
          {field('visit_date', 'Visit Date (Manila time)', { type: 'date', min: campusToday() })}
          {field('passenger_count', 'Additional Passengers / Companions', { type: 'number', min: 0, max: maxPassengers, step: 1, inputMode: 'numeric' })}
        </div>
        <p className="mt-2 text-xs text-slate-600">Your pass is valid for the visit date. Entry and exit times are recorded at the gate. Total occupants: <strong>{passengerCount === null ? '—' : passengerCount + (self ? 1 : 2)}</strong></p>
      </section>

      <section className="guest-form-section" aria-labelledby="driver-details">
        <h3 id="driver-details">Driver</h3>
        {saved === null ? <p role="status" className="text-sm text-slate-600">Loading your saved documents…</p> : <div className="space-y-3">
          {savedError && <p role="alert" className="text-xs text-amber-800">{savedError} You can still upload documents.</p>}
          <div className="guest-form-grid">
            {select('driver-choice', 'Who will drive?', self ? 'self' : 'other', chooseDriver, [['self', 'I will drive'], ['other', 'Another person will drive']])}
            {!self && select('driver-license-source', "Driver's License", licenseMode, value => { upload('license', null); setDriverSource(value as 'saved' | 'upload'); },
              [['saved', drivers.length ? "Use Saved Driver's License" : "Use Saved Driver's License (none saved)", !drivers.length], ['upload', "Upload New Driver's License"]])}
            {!self && licenseMode === 'saved' && select('saved-driver', 'Saved Driver', savedDriver, setSavedDriver,
              [['', 'Select a driver', true], ...drivers.map(d => [String(d.source), d.name] as [string, string])], errors.saved_driver)}
          </div>
          {self && personal && !personalUsable && !replaceLicense && <p role="alert" className="text-sm text-red-700">{personal.problem ?? 'Your saved license expires before the visit date. Upload your renewed license.'}</p>}
          {licenseMode === 'saved' && self && personal && <LicenseSummary license={personal} visitDate={date} title="Driver (you)"
            action={<button type="button" onClick={() => setReplaceLicense(true)} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Replace License</button>} />}
          {licenseMode === 'saved' && !self && chosenDriver && <LicenseSummary license={chosenDriver} visitDate={date} title="Driver" />}
          {licenseMode === 'upload' && <div className="guest-doc-grid">
            {documentField('license', self ? "Your Driver's License" : "Driver's License Photo")}
            {self && replaceLicense && personalUsable && <div className="self-start"><button type="button" onClick={() => { upload('license', null); setReplaceLicense(false); }} className="text-xs font-semibold text-[#080677] underline">Keep my saved license</button></div>}
          </div>}
          <FieldError message={licenseMode === 'saved' ? errors.license : undefined} />
        </div>}
      </section>

      {saved !== null && <section className="guest-form-section" aria-labelledby="vehicle-details">
        <h3 id="vehicle-details">Vehicle</h3>
        <div className="space-y-3">
          <div className="guest-form-grid">
            {select('vehicle-source', 'Vehicle Documents', mode, value => chooseVehicle(value as 'saved' | 'upload'),
              [['saved', vehicles.length ? 'Use Saved Vehicle' : 'Use Saved Vehicle (none saved)', !vehicles.length], ['upload', 'Upload New Vehicle']])}
            {mode === 'saved' && select('saved-vehicle', 'Saved Vehicle', savedVehicleId, value => chooseVehicle('saved', value),
              [['', 'Select a vehicle', true], ...vehicles.map(v => [String(v.vehicle_id), vehicleName(v)] as [string, string])], errors.saved_vehicle_id)}
          </div>
          {chosenVehicle && <div className="guest-saved-summary" aria-label="Saved vehicle">
            <dl>
              <div><dt>Vehicle</dt><dd>{[chosenVehicle.make, chosenVehicle.model, chosenVehicle.vehicle_type].filter(Boolean).join(' ') || '—'}</dd></div>
              <div><dt>Plate Number</dt><dd>{chosenVehicle.plate_number}</dd></div>
              <div><dt>Registration Valid Through</dt><dd>{chosenVehicle.registration_valid_until}</dd></div>
              <div><dt>Status</dt><dd className={replacing || !chosenVehicle.type_available ? 'text-red-700 font-semibold' : 'text-emerald-700 font-semibold'}>{!chosenVehicle.type_available ? 'Vehicle type unavailable' : replacing ? 'Needs replacement' : 'Valid'}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-2">
              {!chosenVehicle.missing.or && <SavedDocumentButton requestId={chosenVehicle.source} kind="or" label="Official Receipt (OR)" />}
              {!chosenVehicle.missing.cr && <SavedDocumentButton requestId={chosenVehicle.source} kind="cr" label="Certificate of Registration (CR)" />}
            </div>
          </div>}
          {chosenVehicle && needs.or && <p role="alert" className="text-sm text-red-700">{chosenVehicle.missing.or ? 'The saved Official Receipt is unavailable.' : 'The saved registration expires before the visit date.'} Upload the renewed Official Receipt (OR). The saved CR is kept.</p>}
          {chosenVehicle && needs.cr && <p role="alert" className="text-sm text-red-700">The saved Certificate of Registration is unavailable. Upload it again.</p>}
          {(mode === 'upload' || replacing) && <div className="guest-doc-grid">
            {needs.or && documentField('or', 'Official Receipt (OR)')}
            {needs.cr && documentField('cr', 'Certificate of Registration (CR)')}
          </div>}
          {replacing && tokensReady && !vehicle && !vehicleError && <p role="status" className="text-sm">Checking the OR and CR together...</p>}
          <FieldError message={vehicleError || vehicle?.problems.join(' ') || errors.vehicle_documents} />
          {replacing && vehicle?.ready && !!date && vehicle.fields.registration_valid_until < date && <FieldError message="The registration must remain valid through the visit date." />}
        </div>
      </section>}

      {(driverDetails || vehicleReady) && <div className="guest-review-summary">
        <h3>Review your visit</h3>
        <dl>
          {form.purpose.trim() && <div><dt>Purpose</dt><dd>{form.purpose.trim()}</dd></div>}
          {date && <div><dt>Visit Date</dt><dd>{date}</dd></div>}
          {passengerCount !== null && <div><dt>Additional Passengers</dt><dd>{passengerCount}</dd></div>}
          {driverDetails && <><div><dt>{self ? 'Driver (you)' : 'Driver'}</dt><dd>{driverDetails.name}</dd></div><div><dt>License</dt><dd>{driverDetails.license_reference} / Expires {driverDetails.expiry_date}</dd></div></>}
          {vehicleReady && (vehicle?.ready && replacing ? <><div><dt>Vehicle</dt><dd>{[vehicle.fields.make, vehicle.fields.model, vehicle.fields.year_model, vehicle.fields.vehicle_type].filter(Boolean).join(' ')}</dd></div>
            <div><dt>Plate Number</dt><dd>{vehicle.fields.plate_number}</dd></div>
            <div><dt>Registration Valid Through</dt><dd>{vehicle.fields.registration_valid_until}</dd></div></>
            : chosenVehicle && <><div><dt>Vehicle</dt><dd>{vehicleName(chosenVehicle)}</dd></div><div><dt>Registration Valid Through</dt><dd>{chosenVehicle.registration_valid_until}</dd></div></>)}
        </dl>
      </div>}
      <p className="text-xs text-slate-600">PASS checks the information read from your documents. Visit approval and the gate identity check are separate.</p>
      <FieldError message={errors.submit || errors.license_source || errors.vehicle_source || errors.plate_number || errors.vehicle_id || errors.visitor_id || errors.valid_from || errors.valid_until} />
      <Button type="submit" disabled={busy || saved === null || !licenseReady || !vehicleReady || passengerCount === null}>{busy ? 'Submitting...' : 'Submit Request'}</Button>
    </form>
  </Card>;
}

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
                <p className="font-semibold text-[#080677] text-sm">{n.title}</p>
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

const EMPTY_PASSWORDS = { current_password: '', password: '', password_confirmation: '' };

function PasswordField({ id, label, value, onChange, autoComplete, disabled, error }: { id: string; label: string; value: string; onChange: (value: string) => void; autoComplete: string; disabled: boolean; error?: string }) {
  const [shown, setShown] = useState(false);
  return <div>
    <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1.5">{label}<Required /></label>
    <div className="relative">
      <input id={id} type={shown ? 'text' : 'password'} required minLength={id === 'current-password' ? undefined : 8} maxLength={72} autoComplete={autoComplete}
        value={value} onChange={event => onChange(event.target.value)} disabled={disabled} aria-invalid={!!error} className={`${inputClass(error)} pr-12 [&::-ms-reveal]:hidden`} />
      <button type="button" onClick={() => setShown(value => !value)} aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500 hover:text-slate-700">{shown ? <EyeOff size={18} /> : <Eye size={18} />}</button>
    </div>
    <FieldError message={error} />
  </div>;
}

/** Same arrangement as the Parking Staff profile: one read-only list, then Edit Contact and Update Password dialogs. */
function VisitorProfile({ profile, onSaved }: { profile: Profile; onSaved: (message: string) => Promise<void> }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [editor, setEditor] = useState<'contact' | 'email' | 'password' | null>(null);
  const [contact, setContact] = useState({ contact_number: '', affiliation: '' });
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const open = (kind: 'contact' | 'email' | 'password') => {
    setContact({ contact_number: profile.contact_number ?? '', affiliation: profile.affiliation ?? '' });
    setPasswords(EMPTY_PASSWORDS); setErrors({}); setError(''); setEditor(kind);
  };
  const close = () => { if (lock.current) return; setEditor(null); setPasswords(EMPTY_PASSWORDS); setErrors({}); setError(''); };
  const run = async (event: React.FormEvent, action: () => Promise<void>) => {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErrors({}); setError('');
    try { await action(); } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors); setError(Object.keys(err.fieldErrors).length ? '' : err.message); }
      else setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally { lock.current = false; setBusy(false); }
  };
  const saveContact = (event: React.FormEvent) => run(event, async () => {
    const r = await apiRequest<{ message: string }>('/api/guest/profile', { method: 'PATCH', body: {
      first_name: profile.first_name, middle_name: profile.middle_name ?? '', last_name: profile.last_name, ...contact } });
    lock.current = false; setEditor(null);
    await onSaved(r.message);
  });
  const savePassword = (event: React.FormEvent) => run(event, async () => {
    await apiRequest<{ message: string }>('/api/profile/password', { method: 'POST', body: passwords });
    setPasswords(EMPTY_PASSWORDS); lock.current = false; setEditor(null);
    await logout();
    navigate('/login?password=changed', { replace: true });
  });
  const fields: [string, string | null][] = [
    ['Full Name', profile.full_name], ['Account ID', profile.user_code], ['Account Type', 'Guest / Visitor'],
    ['Email', profile.email], ['Contact Number', profile.contact_number],
    ...(profile.affiliation ? [['Company / Affiliation', profile.affiliation] as [string, string]] : []),
    ['Member Since', profile.member_since ? formatCampusDateTime(profile.member_since) : null],
  ];
  return <div className="max-w-3xl">
    <SharedCard className="p-5 sm:p-6">
      <dl className="space-y-3">{fields.map(([label, value]) => <div key={label} className="flex flex-col sm:flex-row sm:justify-between gap-1 text-sm border-b border-slate-50 pb-2">
        <dt className="text-slate-500">{label}</dt><dd className="font-medium break-words sm:text-right sm:max-w-[65%]">{value || '—'}</dd>
      </div>)}</dl>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => open('contact')}>Edit Contact</Button>
        <Button variant="outline" onClick={() => open('password')}>Update Password</Button>
      </div>
    </SharedCard>
    <Modal open={editor !== null} onClose={close} title={editor === 'password' ? 'Update Password' : editor === 'email' ? 'Change Email Address' : 'Edit Contact'} size="sm">
      {editor === 'contact' && <form onSubmit={saveContact} className="space-y-4" aria-busy={busy}>
        <div><label htmlFor="contact-email" className="block text-sm font-medium text-slate-700 mb-1.5">Email address</label>
          <div className="flex gap-2"><input id="contact-email" value={profile.email} readOnly className={`${inputClass()} bg-slate-50 text-slate-600`} />
            <button type="button" onClick={() => setEditor('email')} disabled={busy} className="shrink-0 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-[#080677] hover:bg-blue-50 disabled:opacity-50">Change</button></div>
          <p className="text-xs text-slate-500 mt-1">A new address is used only after you confirm the code sent to it.</p></div>
        <MobileInput label="Mobile Number" required value={contact.contact_number} disabled={busy}
          onValueChange={value => setContact(c => ({ ...c, contact_number: value }))} error={errors.contact_number} />
        <Input label="Company / Affiliation (optional)" maxLength={150} value={contact.affiliation} disabled={busy}
          onChange={event => setContact(c => ({ ...c, affiliation: event.target.value }))} error={errors.affiliation} />
        {(error || errors.first_name || errors.last_name) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error || errors.first_name || errors.last_name}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save Changes'}</Button>
        </div>
      </form>}
      {editor === 'email' && <EmailChange current={profile.email} onDone={async message => { setEditor(null); await onSaved(message); }} />}
      {editor === 'password' && <form onSubmit={savePassword} className="space-y-4" aria-busy={busy}>
        <PasswordField id="current-password" label="Current Password" autoComplete="current-password" value={passwords.current_password} disabled={busy}
          onChange={value => setPasswords(p => ({ ...p, current_password: value }))} error={errors.current_password} />
        <PasswordField id="new-password" label="New Password" autoComplete="new-password" value={passwords.password} disabled={busy}
          onChange={value => setPasswords(p => ({ ...p, password: value }))} error={errors.password} />
        <PasswordField id="confirm-new-password" label="Confirm New Password" autoComplete="new-password" value={passwords.password_confirmation} disabled={busy}
          onChange={value => setPasswords(p => ({ ...p, password_confirmation: value }))} error={errors.password_confirmation} />
        <p className="text-xs text-slate-500">Changing your password signs out your existing sessions.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Update Password'}</Button>
        </div>
      </form>}
    </Modal>
  </div>;
}

/** Two steps: current password + new address (a code is sent there), then the code. The email changes only after step 2. */
function EmailChange({ current, onDone }: { current: string; onDone: (message: string) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setErrors({});
    try { await action(); } catch (err) {
      setErrors(err instanceof ApiError && Object.keys(err.fieldErrors).length ? err.fieldErrors : { form: err instanceof Error ? err.message : 'The email address could not be changed.' });
    } finally { setBusy(false); }
  };
  const request = (event: React.FormEvent) => { event.preventDefault(); void run(async () => {
    const r = await apiRequest<{ message: string }>('/api/guest/profile/email', { method: 'POST', body: { email: email.trim(), current_password: password } });
    setPassword(''); setSent(r.message);
  }); };
  const confirm = (event: React.FormEvent) => { event.preventDefault(); void run(async () => {
    const r = await apiRequest<{ message: string }>('/api/guest/profile/email/confirm', { method: 'POST', body: { code: code.trim() } });
    await onDone(r.message);
  }); };
  const input = (id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, error?: string) =>
    <div><label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1.5">{label}<Required /></label><input id={id} {...props} disabled={busy} className={inputClass(error)} /><FieldError message={error} /></div>;
  return !sent ? <form onSubmit={request} className="space-y-4">
    <p className="text-sm text-slate-600">Current: <span className="font-medium break-all">{current}</span></p>
    {input('new-email', 'New Email Address', { type: 'email', required: true, maxLength: 255, autoComplete: 'email', value: email, onChange: e => setEmail(e.target.value) }, errors.email)}
    {input('email-password', 'Current Password', { type: 'password', required: true, autoComplete: 'current-password', value: password, onChange: e => setPassword(e.target.value) }, errors.current_password)}
    {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
    <Button type="submit" disabled={busy || !email.trim() || !password}>{busy ? 'Sending…' : 'Send code'}</Button>
  </form> : <form onSubmit={confirm} className="space-y-4">
    <p role="status" className="text-sm text-slate-600">{sent} Enter it below to confirm <span className="font-medium break-all">{email.trim()}</span>.</p>
    {input('email-code', 'Confirmation Code', { inputMode: 'numeric', pattern: '[0-9]{6}', maxLength: 6, required: true, autoComplete: 'one-time-code', value: code, onChange: e => setCode(e.target.value.replace(/\D/g, '')) }, errors.code || errors.email)}
    {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || code.length !== 6}>{busy ? 'Confirming…' : 'Confirm new email'}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => { setSent(''); setCode(''); }}>Use another address</Button></div>
  </form>;
}

// Exported for tests.
export { RequestForm, VisitorProfile };
