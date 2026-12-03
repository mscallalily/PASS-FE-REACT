import { validateFile, IMAGE_ACCEPT } from './FileUpload';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck, Smartphone, Camera, X } from 'lucide-react';
import { ApiError, jsonRequest, uploadJson } from '../lib/http';
import QrCode from './QrCode';

export const REGISTRATION_STEPS = ['Institutional identity', 'Driver’s license', 'Vehicle OR/CR', 'Review & complete'] as const;
type CheckResult = { label: string; result: 'pass' | 'fail' | 'not_checked'; detail: string };
type SchoolRecord = Record<string, string | number | null> & { institution_id: string; user_type: 'college_student' | 'shs_student' | 'employee'; full_name: string | null };
type Identity = { status: 'ready' | 'inactive' | 'incomplete' | 'already_registered' | 'restart'; message: string; record: SchoolRecord | null };
type License = { status: 'passed' | 'retake' | 'expired' | 'name_mismatch' | 'duplicate' | 'unavailable'; message: string; fields: Record<string, string | null>; checks: Record<string, CheckResult>; reasons: string[] };
type VehicleDocument = { status: 'read' | 'retake' | 'wrong_document' | 'unavailable'; message: string | null };
type Vehicle = { documents: Partial<Record<'or' | 'cr', VehicleDocument>>; summary: Record<string, string | number | null>; checks: Record<string, CheckResult>; problems: string[]; ready: boolean };
type Status = { email: string; email_verified: boolean; completed: boolean; expires_at: string; identity: Identity | null; license_revision?: string; license_processing: boolean; license: License | null; vehicle: Vehicle | null };
type Session = { id: string; key: string };
type Result = { status: string; rfid_status: 'ready_for_collection' | 'awaiting_stock'; rfid_message: string };
const DRAFT_KEY = 'pass-registration-draft-v3';
const USER_TYPES: Record<SchoolRecord['user_type'], string> = { college_student: 'College student', shs_student: 'Senior High School student', employee: 'Employee' };
const RECORD_FIELDS: Record<SchoolRecord['user_type'], [string, string][]> = {
  college_student: [['student_number', 'Student number'], ['department', 'College department'], ['program', 'Program'], ['year_level', 'Year level']],
  shs_student: [['lrn', 'Learner Reference Number (LRN)'], ['grade_level', 'Grade level'], ['track', 'Track'], ['strand', 'Strand']],
  employee: [['employee_number', 'Employee number'], ['department', 'Department or office'], ['position', 'Position'], ['employee_category', 'Employee category']],
};
const CATEGORIES: Record<string, string> = { faculty: 'Faculty', administrative: 'Administrative staff', office: 'Office staff', security: 'Security personnel', janitorial: 'Janitorial staff', maintenance: 'Maintenance staff', other: 'Other staff' };
const LICENSE_LABELS: [string, string][] = [['full_name', 'Full name on license'], ['license_number', 'License number'], ['expiry_date', 'Expiration date']];
const VEHICLE_LABELS: [string, string][] = [['plate_number', 'Plate number'], ['vehicle_type', 'Vehicle type'], ['make', 'Make'], ['model', 'Model / series'], ['mv_file_number', 'MV file number'], ['registration_valid_until', 'Registration valid until']];
const DOCUMENTS = { or: 'Official Receipt (OR)', cr: 'Certificate of Registration (CR)' } as const;

const recordValue = (record: SchoolRecord, key: string) => {
  const value = record[key];
  if (value === null || value === undefined || value === '') return 'Not provided';
  if (key === 'employee_category') return CATEGORIES[String(value)] ?? String(value);
  if (key === 'year_level') return `Year ${value}`;
  if (key === 'grade_level') return `Grade ${value}`;
  return String(value);
};

function Checks({ checks }: { checks: Record<string, CheckResult> }) {
  return <ul className="mt-2 space-y-1 text-sm">{Object.entries(checks).map(([key, check]) => <li key={key} className="flex items-start gap-2">{check.result === 'pass' ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <X size={16} className="mt-0.5 shrink-0 text-rose-600" />}<span><span className="font-medium">{check.label}</span> — {check.detail}</span></li>)}</ul>;
}

function Details({ rows }: { rows: [string, string][] }) {
  return <dl className="rounded-xl bg-slate-50 p-4 space-y-2">{rows.map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm font-semibold break-words">{value}</dd></div>)}</dl>;
}

export default function RegistrationForm({ onBackToLogin, onExit }: { variant?: 'web' | 'mobile'; onBackToLogin: () => void; onExit?: () => void }) {
  const [email, setEmail] = useState(''), [step, setStep] = useState(0);
  const [session, setSession] = useState<Session | null>(null), [status, setStatus] = useState<Status | null>(null), [code, setCode] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [agree, setAgree] = useState(false), [confirmDocuments, setConfirmDocuments] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState<string | null>(null), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({}), [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState('');
  const [handoff, setHandoff] = useState<{ url: string; expires: string } | null>(null), [done, setDone] = useState(false), [expired, setExpired] = useState(false);
  const generation = useRef(0), alive = useRef(true), busyRef = useRef(false), selectedRef = useRef(false), camera = useRef<HTMLInputElement>(null), library = useRef<HTMLInputElement>(null);
  const autoChecked = useRef<File | null>(null);
  const documentCamera = { or: useRef<HTMLInputElement>(null), cr: useRef<HTMLInputElement>(null) }, documentLibrary = { or: useRef<HTMLInputElement>(null), cr: useRef<HTMLInputElement>(null) };
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);
  useEffect(() => { if (!file) { setPreview(''); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    // Picks up a license photo taken on another device through the phone link.
    if (!session || done || expired || step !== 1) return;
    let current = true, pending = false;
    const poll = async () => {
      if (pending || busyRef.current || selectedRef.current || document.hidden) return;
      pending = true; const g = generation.current;
      try {
        const r = await jsonRequest<{ data: Status }>(`/api/registration/sessions/${session.id}`, { headers: { 'X-Registration-Key': session.key } });
        if (current && g === generation.current) { setStatus(r.data); if (r.data.license?.status === 'passed') setHandoff(null); }
      } catch (e) { if (current && e instanceof ApiError && [404, 410].includes(e.status)) { setExpired(true); setError(e.message); } }
      finally { pending = false; }
    };
    const timer = window.setInterval(() => { void poll(); }, 3000);
    return () => { current = false; clearInterval(timer); };
  }, [session, done, expired, step]);
  const fail = (e: unknown) => { if (!alive.current) return; setError(e instanceof Error ? e.message : 'The action could not complete. Try again.'); if (e instanceof ApiError) { setErrors(e.fieldErrors); if ([404, 410].includes(e.status)) setExpired(true); } };
  const act = async (action: () => Promise<void>) => {
    if (busyRef.current) return; busyRef.current = true; generation.current++; setBusy(true); setUploadProgress(null); setError(''); setErrors({});
    try { await action(); } catch (e) { fail(e); } finally { busyRef.current = false; if (alive.current) setBusy(false); }
  };
  const call = async <T,>(suffix: string, options: RequestInit = {}, timeout = 30000): Promise<T> => {
    if (!session) throw new Error('Start registration first.');
    return jsonRequest<T>(`/api/registration/sessions/${session.id}${suffix}`, { ...options, headers: { Accept: 'application/json', 'X-Registration-Key': session.key, ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers } }, timeout);
  };
  const start = () => act(async () => {
    const value = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) throw new Error('Enter the email address registered with the school.');
    const r = await jsonRequest<{ session_id: string; owner_key: string; data: Status; message: string }>('/api/registration/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: value }) }, 30000);
    if (!alive.current) return;
    setSession({ id: r.session_id, key: r.owner_key }); setStatus(r.data); setMessage(r.message); setStep(0);
  });
  const verify = () => act(async () => { const r = await call<{ data: Status; message: string }>('/verify', { method: 'POST', body: JSON.stringify({ code }) }); setStatus(r.data); setMessage(r.message); setCode(''); });
  const choose = (chosen?: File) => {
    if (!chosen || busyRef.current) return;
    if (validateFile(chosen, IMAGE_ACCEPT)) { setError('Choose a JPG or PNG photo of 5 MB or smaller.'); return; }
    setFile(chosen); selectedRef.current = true; setError(''); setMessage('Photo selected. Reading your license…');
    // A new selection cannot silently reuse a previous passed result.
    setStatus(s => s ? { ...s, license: null } : s);
  };
  const checkPhoto = () => act(async () => {
    if (!file) throw new Error('Take or choose a license photo first.');
    setUploading('license'); setHandoff(null); const body = new FormData(); body.append('license_file', file);
    try { const r = await uploadJson<{ data: Status }>(`/api/registration/sessions/${session!.id}/license`, body, { 'X-Registration-Key': session!.key }, setUploadProgress); setStatus(r.data); setMessage(r.data.license?.message || 'License check finished.'); setFile(null); selectedRef.current = false; }
    finally { setUploading(null); }
  });
  useEffect(() => {
    if (file && !busy && autoChecked.current !== file) { autoChecked.current = file; void checkPhoto(); }
    // Check each newly captured/selected photo once; retries remain an explicit action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, busy]);
  const uploadDocument = (kind: 'or' | 'cr', chosen?: File) => {
    if (!chosen) return;
    if (validateFile(chosen, IMAGE_ACCEPT)) { setError('Choose a JPG or PNG photo of 5 MB or smaller.'); return; }
    void act(async () => {
      setUploading(kind); const body = new FormData(); body.append('document_type', kind); body.append('document', chosen);
      try { const r = await uploadJson<{ data: Status; message: string | null }>(`/api/registration/sessions/${session!.id}/vehicle-documents`, body, { 'X-Registration-Key': session!.key }, setUploadProgress); setStatus(r.data); setMessage(r.message || `${DOCUMENTS[kind]} checked.`); }
      finally { setUploading(null); }
    });
  };
  const createLink = () => act(async () => {
    const r = await call<{ capture_key: string; capture_path: string; expires_at: string }>('/handoff', { method: 'POST', body: '{}' });
    const url = new URL(r.capture_path, window.location.origin); url.hash = new URLSearchParams({ id: session!.id, key: r.capture_key }).toString();
    setStatus(s => s ? { ...s, license: null, license_processing: false } : s);
    setHandoff({ url: url.toString(), expires: r.expires_at }); setMessage('Scan this QR using the camera on your other device. Keep this registration open.');
  });
  const cancelLink = () => act(async () => { await call('/handoff', { method: 'DELETE' }); setHandoff(null); setMessage('The photo link was cancelled.'); });
  const restart = () => act(async () => {
    if (session && !expired) await call('', { method: 'DELETE' });
    try { window.sessionStorage.removeItem(DRAFT_KEY); } catch {}
    setSession(null); setStatus(null); setStep(0); setHandoff(null); setExpired(false); setFile(null); selectedRef.current = false; setPassword(''); setConfirmation(''); setAgree(false); setConfirmDocuments(false); setCode(''); setMessage('Enter your school-registered email to start again.');
  });
  const submit = () => act(async () => {
    if (!session || status?.license?.status !== 'passed' || !status.vehicle?.ready) throw new Error('Complete every step before finishing registration.');
    const r = await jsonRequest<{ message: string; registration: Result }>('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Registration-Key': session.key }, body: JSON.stringify({ session_id: session.id, password, password_confirmation: confirmation, agree, confirm_documents: confirmDocuments, workflow_version: 'school-directory-v1' }) }, 60000);
    setResult(r.registration ?? null); setPassword(''); setConfirmation(''); setHandoff(null); setFile(null); setDone(true);
  });

  const [restoringDraft, setRestoringDraft] = useState(true), [restoreError, setRestoreError] = useState(''), [resumeAttempt, setResumeAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const restore = async () => {
      setRestoringDraft(true); setRestoreError('');
      try {
        const raw = await Promise.resolve(window.sessionStorage.getItem(DRAFT_KEY)); if (!raw || !current) return;
        const saved = JSON.parse(raw);
        if (typeof saved.id !== 'string' || typeof saved.key !== 'string' || saved.key.length !== 64) return;
        const r = await jsonRequest<{ data: Status }>(`/api/registration/sessions/${saved.id}`, { headers: { 'X-Registration-Key': saved.key } });
        if (!current) return;
        if (r.data.completed) { window.sessionStorage.removeItem(DRAFT_KEY); return; }
        setSession(saved); setStatus(r.data); setEmail(r.data.email);
        const ready = r.data.identity?.status === 'ready';
        setStep(!ready ? 0 : r.data.license?.status !== 'passed' ? 1 : !r.data.vehicle?.ready ? 2 : 3);
        setMessage('Your saved registration was restored.');
      } catch (e) { if (current) { if (e instanceof ApiError && [404, 410].includes(e.status)) { window.sessionStorage.removeItem(DRAFT_KEY); } else setRestoreError('Your saved draft could not be loaded. Retry before starting again.'); } }
      finally { if (current) setRestoringDraft(false); }
    };
    void restore(); return () => { current = false; };
  }, [resumeAttempt]);
  useEffect(() => { if (session && !done && !expired) { try { window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(session)); } catch {} } }, [session, done, expired]);
  useEffect(() => { if (done || expired) { try { window.sessionStorage.removeItem(DRAFT_KEY); } catch {} } }, [done, expired]);
  const input = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60';
  const identity = status?.identity, record = identity?.record ?? null, license = status?.license, vehicle = status?.vehicle;
  const working = busy || !!status?.license_processing;
  const recordRows = (r: SchoolRecord): [string, string][] => [['Full name', r.full_name || 'Not provided'], ['User type', USER_TYPES[r.user_type]], ...RECORD_FIELDS[r.user_type].map(([key, label]) => [label, recordValue(r, key)] as [string, string]), ['Registered email', status?.email ?? '']];
  if (restoringDraft) return <p role="status" className="text-sm">Checking saved registration…</p>;
  if (restoreError) return <div className="space-y-4"><p role="alert" className="text-sm text-red-700">{restoreError}</p><button type="button" onClick={() => setResumeAttempt(v => v + 1)} className="rounded-xl bg-blue-800 p-3 text-white">Retry saved registration</button><button type="button" onClick={() => { try { window.sessionStorage.removeItem(DRAFT_KEY); } catch {} setRestoreError(''); }} className="ml-3 rounded-xl border p-3">Start a new draft</button></div>;
  if (done || status?.completed) return <div className="space-y-4 text-center"><ShieldCheck className="mx-auto text-emerald-600" size={44} /><h2 className="text-xl font-semibold text-slate-900">Registration Successful</h2>
    {result && <p className={`mx-auto inline-block rounded-full px-3 py-1 text-sm font-semibold ${result.rfid_status === 'ready_for_collection' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{result.rfid_status === 'ready_for_collection' ? 'Ready for RFID Collection' : 'Awaiting RFID Stock'}</p>}
    <p className="text-sm text-slate-600">{result?.rfid_message ?? 'Your PASS account is active. Sign in to see your vehicle and RFID status.'}</p>
    <button type="button" className="w-full rounded-xl bg-blue-700 p-3 text-white" onClick={onBackToLogin}>Go to sign in</button></div>;
  return <div className="space-y-5">
    <ol className="grid grid-cols-4 gap-2" aria-label="Registration progress">{REGISTRATION_STEPS.map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined} className={`text-xs ${i === step ? 'text-blue-800 font-semibold' : 'text-slate-500'}`}><span className={`mb-2 flex h-7 w-7 items-center justify-center rounded-full ${i <= step ? 'bg-blue-700 text-white' : 'bg-slate-100'}`}>{i < step ? <Check size={14} /> : i + 1}</span>{label}</li>)}</ol>
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}{Object.values(errors).length > 0 && <ul className="mt-2 list-disc pl-5">{Object.entries(errors).filter(([k]) => !['email'].includes(k)).map(([k, value]) => <li key={k}>{value}</li>)}</ul>}</div>}
    {busy && uploadProgress !== null && <div role="status" aria-live="polite" className="space-y-1 text-sm text-blue-800"><p>{uploadProgress < 100 ? `Uploading photo: ${uploadProgress}%` : 'Photo uploaded. Waiting for the server check…'}</p><progress aria-label="Photo upload" max={100} value={uploadProgress} className="w-full" /></div>}
    {message && <p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    {expired ? <button type="button" className="w-full rounded-xl bg-blue-700 p-3 text-white" onClick={restart} disabled={busy}>Start a new registration</button> : <>
    {step === 0 && !session && <form onSubmit={e => { e.preventDefault(); void start(); }} className="space-y-4">
      <h2 className="font-semibold text-slate-900">Institutional identity</h2>
      <p className="text-sm text-slate-600">Enter the email address registered with DYCI. Your details are retrieved from the school records, so you do not need to type your name, ID number or department.</p>
      <label className="block text-sm font-medium text-slate-700">School-registered email<input className={`${input} mt-1`} value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="yourname@dyci.edu.ph" required maxLength={255} autoComplete="email" disabled={busy} aria-invalid={!!errors.email} />{errors.email && <span className="block text-xs text-red-600 mt-1">{errors.email}</span>}</label>
      <p className="text-xs text-slate-500">Students use their DYCI institutional email. Employees may use the personal email registered with HR.</p>
      <button disabled={busy || !email.trim()} className="w-full rounded-xl bg-blue-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Checking school records…' : 'Send verification code'}</button>
    </form>}
    {step === 0 && session && !status?.email_verified && <form onSubmit={e => { e.preventDefault(); void verify(); }} className="space-y-4"><h2 className="font-semibold text-slate-900">Verify your email</h2><p className="text-sm text-slate-600">Enter the 6-digit code sent to <strong className="break-all">{status?.email ?? email}</strong>. It expires after 10 minutes.</p><label className="block text-sm">Verification code<input className={`${input} mt-1 tracking-widest`} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required disabled={busy} /></label><button className="w-full bg-blue-700 rounded-xl p-3 text-white disabled:opacity-50" disabled={busy || code.length !== 6}>Verify email</button><button type="button" className="text-sm text-blue-700" disabled={busy} onClick={() => act(async () => { const r = await call<{ message: string }>('/code', { method: 'POST', body: '{}' }); setMessage(r.message); })}>Send / resend code</button></form>}
    {step === 0 && session && status?.email_verified && identity && <div className="space-y-4">
      <h2 className="font-semibold text-slate-900">Your school record</h2>
      {identity.status === 'ready' && record ? <>
        <div role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-900"><strong>Email verified · School record found</strong><p className="mt-1 text-sm">These details come from the school records and cannot be edited here. Contact the Registrar (students) or HR office (employees) if something is wrong.</p></div>
        <Details rows={recordRows(record)} />
        <button type="button" onClick={() => { setMessage(''); setStep(1); }} className="w-full rounded-xl bg-blue-700 p-3 text-white">Continue to driver’s license</button>
      </> : <div role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-950"><strong>{identity.status === 'inactive' ? 'School record inactive' : identity.status === 'incomplete' ? 'School record incomplete' : identity.status === 'already_registered' ? 'Account already exists' : 'Start again'}</strong><p className="mt-1 text-sm">{identity.message}</p></div>}
    </div>}
    {step === 1 && <div className="space-y-4"><h2 className="font-semibold text-slate-900">Driver’s license front</h2><p className="text-sm text-slate-600">Keep all four corners visible and hold the camera parallel to the card. Use good light without glare. The name, license number and expiration date are read automatically and checked against your school record.</p>
      <input ref={camera} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} /><input ref={library} type="file" accept="image/jpeg,image/png" hidden onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="grid grid-cols-2 gap-3"><button type="button" disabled={working} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => camera.current?.click()}><Camera size={18} className="mx-auto mb-1" />Take photo</button><button type="button" disabled={working} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => library.current?.click()}>Choose photo</button></div>
      {preview && <img src={preview} className="max-h-60 w-full rounded-xl object-contain bg-slate-50" alt="Selected license photo" />}
      {file && !working && <button type="button" onClick={checkPhoto} className="w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-50">Check this photo</button>}
      {working && uploading === 'license' && <p role="status" className="flex gap-2 text-sm text-blue-800"><Loader2 size={18} className="animate-spin" />Reading your photo… This can take up to 90 seconds.</p>}
      <button type="button" disabled={working || !!file} onClick={createLink} className="flex items-center gap-2 text-sm text-blue-700 disabled:opacity-50"><Smartphone size={18} />Continue on another device</button>
      {handoff && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3"><p className="text-sm">Scan with your phone camera. It will only upload the photo to this registration.</p><QrCode value={handoff.url} size={180} label="Temporary PASS license capture link" /><p className="text-xs text-slate-600">{Date.parse(handoff.expires) > now ? `Expires in ${Math.ceil((Date.parse(handoff.expires) - now) / 60000)} minute(s).` : 'This link has expired. Generate a new link.'}</p>{['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname) && <p role="alert" className="text-sm text-rose-800">This page uses a localhost address. For a phone link, open PASS using your laptop’s Wi-Fi IP address instead, then create a new link.</p>}<button type="button" className="text-sm text-blue-700" onClick={() => { if (!navigator.clipboard) { setError('Select and copy the temporary link below, or scan the QR with your phone.'); return; } void navigator.clipboard.writeText(handoff.url).then(() => setMessage('Temporary link copied. Share it only with your own device.')).catch(() => setError('Select and copy the temporary link below, or scan the QR with your phone.')); }}>Copy temporary link</button><input aria-label="Temporary photo link" className={`${input} text-xs`} readOnly value={handoff.url} autoComplete="off" spellCheck={false} onFocus={e => e.currentTarget.select()} /><button type="button" disabled={busy} onClick={cancelLink} className="block text-sm text-rose-700">Cancel this phone link</button></div>}
      {license && <div className={`rounded-xl p-4 ${license.status === 'passed' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-950'}`} role="status"><strong>{license.status === 'passed' ? 'License checks passed' : license.status === 'expired' ? 'License expired' : license.status === 'name_mismatch' ? 'Name does not match your school record' : license.status === 'duplicate' ? 'License already registered' : license.status === 'unavailable' ? 'Reader unavailable' : 'Retake your photo'}</strong><p className="mt-1 text-sm">{license.message}</p>
        {license.status !== 'passed' && license.reasons.length > 1 && <ul className="mt-2 list-disc pl-5 text-sm">{license.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
        {Object.values(license.fields).some(Boolean) && <dl className="mt-3 grid gap-3 sm:grid-cols-3">{LICENSE_LABELS.map(([key, label]) => <div key={key}><dt className="text-xs opacity-80">{label}</dt><dd className="text-sm font-semibold break-words">{license.fields[key] || 'Not read'}</dd></div>)}</dl>}
        <Checks checks={license.checks} /></div>}
      <p className="text-xs text-slate-500">JPG or PNG · up to 5 MB. Details cannot be typed or edited; retake the photo if a field is not read clearly. This check confirms readability and consistency only, not official LTO verification.</p>
      <button type="button" disabled={license?.status !== 'passed' || working || !!file} onClick={() => { setMessage(''); setStep(2); }} className="w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">Continue to vehicle OR/CR</button>
      <button type="button" className="text-sm text-blue-700" onClick={() => setStep(0)} disabled={busy}>Back</button>
    </div>}
    {step === 2 && <div className="space-y-4"><h2 className="font-semibold text-slate-900">Vehicle OR and CR</h2><p className="text-sm text-slate-600">Upload clear photos of the current Official Receipt (OR) and Certificate of Registration (CR) of the vehicle you will park. The vehicle details are read from both documents.</p>
      <div className="grid gap-3 sm:grid-cols-2">{(['or', 'cr'] as const).map(kind => { const doc = vehicle?.documents[kind]; return <div key={kind} className="rounded-xl border border-slate-200 p-4 space-y-3">
        <p className="text-sm font-semibold text-slate-900">{DOCUMENTS[kind]}</p>
        <input aria-label={`${DOCUMENTS[kind]} camera`} ref={documentCamera[kind]} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={e => { uploadDocument(kind, e.target.files?.[0]); e.target.value = ''; }} /><input aria-label={`${DOCUMENTS[kind]} upload`} ref={documentLibrary[kind]} type="file" accept="image/jpeg,image/png" hidden onChange={e => { uploadDocument(kind, e.target.files?.[0]); e.target.value = ''; }} />
        <div className="grid grid-cols-2 gap-2"><button type="button" disabled={busy} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => documentCamera[kind].current?.click()}><Camera size={18} className="mx-auto mb-1" />Take photo</button><button type="button" disabled={busy} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => documentLibrary[kind].current?.click()}>{doc ? 'Replace' : 'Upload'}</button></div>
        {uploading === kind ? <p role="status" className="flex gap-2 text-sm text-blue-800"><Loader2 size={18} className="animate-spin" />Reading the document…</p>
          : doc ? <p className={`text-sm ${doc.status === 'read' ? 'text-emerald-700' : 'text-amber-800'}`}>{doc.status === 'read' ? <Check size={16} className="mr-1 inline" /> : null}{doc.message}</p> : <p className="text-sm text-slate-500">Not uploaded yet.</p>}
      </div>; })}</div>
      {vehicle && vehicle.documents.or && vehicle.documents.cr && <div className={`rounded-xl p-4 ${vehicle.ready ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-950'}`} role="status">
        <strong>{vehicle.ready ? 'Vehicle details confirmed' : 'Vehicle documents need attention'}</strong>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">{VEHICLE_LABELS.map(([key, label]) => <div key={key}><dt className="text-xs opacity-80">{label}</dt><dd className="text-sm font-semibold break-words">{vehicle.summary[key] ?? 'Not read'}</dd></div>)}</dl>
        {vehicle.problems.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm">{vehicle.problems.map(p => <li key={p}>{p}</li>)}</ul>}
        <Checks checks={vehicle.checks} /></div>}
      <p className="text-xs text-slate-500">JPG or PNG · up to 5 MB each. The registered owner’s name is not required to match yours. Readable documents are not proof of authenticity.</p>
      <button type="button" disabled={!vehicle?.ready || busy} onClick={() => { setMessage(''); setStep(3); }} className="w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">Continue to review</button>
      <button type="button" className="text-sm text-blue-700" onClick={() => setStep(1)} disabled={busy}>Back</button>
    </div>}
    {step === 3 && <form onSubmit={e => { e.preventDefault(); void submit(); }} className="space-y-4"><h2 className="font-semibold text-slate-900">Review and complete</h2>
      {record && <><p className="text-sm font-semibold text-slate-700">School record</p><Details rows={recordRows(record)} /></>}
      {license && <><p className="text-sm font-semibold text-slate-700">Driver’s license</p><Details rows={LICENSE_LABELS.map(([key, label]) => [label, license.fields[key] ?? 'Not read'])} /></>}
      {vehicle && <><p className="text-sm font-semibold text-slate-700">Vehicle</p><Details rows={VEHICLE_LABELS.map(([key, label]) => [label, String(vehicle.summary[key] ?? 'Not read')])} /></>}
      <label className="block text-sm font-medium">Choose password<input className={`${input} mt-1`} type="password" minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} /></label>
      <label className="block text-sm font-medium">Confirm password<input className={`${input} mt-1`} type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} required disabled={busy} /></label>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={confirmDocuments} required onChange={e => setConfirmDocuments(e.target.checked)} disabled={busy} className="mt-1" />I confirm the driver’s license, OR and CR I uploaded are genuine and current, and that I am the license holder.</label>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={agree} required onChange={e => setAgree(e.target.checked)} disabled={busy} className="mt-1" />I agree to the use of my school record and these documents for PASS registration and parking access checks.</label>
      <p className="text-xs text-slate-500">Every check is repeated when you submit. If all pass, your account is activated immediately and an RFID sticker is assigned when one is available.</p>
      <button disabled={busy || !agree || !confirmDocuments || password.length < 8 || confirmation !== password} className="w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">{busy ? 'Completing registration…' : 'Complete registration'}</button>
      <button type="button" className="text-sm text-blue-700" onClick={() => setStep(2)} disabled={busy}>Back</button></form>}
    {session && <button type="button" onClick={restart} disabled={busy || !!status?.license_processing} className="flex items-center gap-2 text-xs text-slate-600 disabled:opacity-50"><RefreshCw size={14} />Use a different email / restart</button>}
    </>}
    <div className="flex justify-between border-t pt-4 text-sm"><button type="button" onClick={onBackToLogin} disabled={busy} className="text-blue-700">Back to sign in</button>{onExit && <button type="button" onClick={onExit} disabled={busy} className="text-slate-500">Exit</button>}</div>
  </div>;
}
