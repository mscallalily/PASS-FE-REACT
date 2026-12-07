import DocumentAssistancePanel, { type AssistanceReport } from "./DocumentAssistancePanel";
import { validateFile, IMAGE_ACCEPT } from './FileUpload';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck, Smartphone, Camera } from 'lucide-react';
import { ApiError, jsonRequest, uploadJson } from '../lib/http';
import QrCode from './QrCode';
import { INSTITUTION_DOMAIN, registrationEmail, registrationEmailFields } from '../lib/registrationEmail';

export const REGISTRATION_STEPS = ['Identity verification', 'Document upload', 'Review & submit'] as const;
type CheckResult = { label: string; result: 'pass' | 'fail' | 'not_checked'; detail: string };
type SchoolRecord = Record<string, string | number | null> & { institution_id: string; user_type: 'college_student' | 'shs_student' | 'employee'; full_name: string | null };
type Identity = { status: 'ready' | 'not_found' | 'inactive' | 'incomplete' | 'already_registered' | 'restart'; message: string; record: SchoolRecord | null };
type License = { status: 'passed' | 'retake' | 'expired' | 'name_mismatch' | 'duplicate' | 'unavailable'; message: string; fields: Record<string, string | null>; checks: Record<string, CheckResult>; reasons: string[] };
type VehicleDocument = { status: 'read' | 'retake' | 'wrong_document' | 'unavailable'; message: string | null };
type Vehicle = { documents: Partial<Record<'or' | 'cr', VehicleDocument>>; summary: Record<string, string | number | null>; checks: Record<string, CheckResult>; problems: string[]; ready: boolean };
type Status = { email: string; email_verified: boolean; completed: boolean; expires_at: string; identity: Identity | null; license_revision?: string; license_processing: boolean; license: License | null; vehicle: Vehicle | null };
type Session = { id: string; key: string };
type Result = { status: string; rfid_status: 'not_assigned' | 'assigned'; rfid_message: string };
const DRAFT_KEY = 'pass-registration-draft-v4';
const USER_TYPES: Record<SchoolRecord['user_type'], string> = { college_student: 'College student', shs_student: 'Senior High School student', employee: 'Employee' };
const IDENTIFIER: Record<SchoolRecord['user_type'], [string, string]> = { college_student: ['student_number', 'Student number'], shs_student: ['lrn', 'Learner Reference Number (LRN)'], employee: ['employee_number', 'Employee number'] };
const RECORD_FIELDS: Record<SchoolRecord['user_type'], [string, string][]> = {
  college_student: [['department', 'College department'], ['program', 'Program'], ['year_level', 'Year level']],
  shs_student: [['grade_level', 'Grade level'], ['track', 'Track'], ['strand', 'Strand']],
  employee: [['department', 'Department or office'], ['position', 'Position'], ['employee_category', 'Employee category']],
};
const CATEGORIES: Record<string, string> = { faculty: 'Faculty', administrative: 'Administrative staff', office: 'Office staff', security: 'Security personnel', janitorial: 'Janitorial staff', maintenance: 'Maintenance staff', other: 'Other staff' };
const DOCUMENTS = { or: 'Official Receipt (OR)', cr: 'Certificate of Registration (CR)' } as const;
const ASSISTANCE = 'If your genuine document still cannot be read after a clear retake, visit the PASS parking office for assistance.';

const recordValue = (record: SchoolRecord, key: string) => {
  const value = record[key];
  if (value === null || value === undefined || value === '') return 'Not provided';
  if (key === 'employee_category') return CATEGORIES[String(value)] ?? String(value);
  if (key === 'year_level') return `Year ${value}`;
  if (key === 'grade_level') return `Grade ${value}`;
  return String(value);
};

function Details({ rows }: { rows: [string, string][] }) {
  return <dl className="rounded-xl bg-slate-50 p-4 space-y-2">{rows.map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm font-semibold break-words">{value}</dd></div>)}</dl>;
}

/** One concise upload status line: never the extracted values. */
function UploadStatus({ working, state, message }: { working: boolean; state: 'none' | 'ok' | 'problem'; message: string }) {
  if (working) return <p role="status" className="flex gap-2 text-sm text-blue-800"><Loader2 size={18} className="animate-spin" />Reading the document…</p>;
  if (state === 'none') return <p className="text-sm text-slate-500">Not uploaded yet.</p>;
  return <p className={`text-sm ${state === 'ok' ? 'text-emerald-700' : 'text-amber-800'}`}>{state === 'ok' && <Check size={16} className="mr-1 inline" />}{message}</p>;
}

export default function RegistrationForm({ onBackToLogin, onExit }: { variant?: 'web' | 'mobile'; onBackToLogin: () => void; onExit?: () => void }) {
  const [email, setEmail] = useState(''), [personalEmail, setPersonalEmail] = useState(false), [step, setStep] = useState(0);
  const [session, setSession] = useState<Session | null>(null), [status, setStatus] = useState<Status | null>(null), [code, setCode] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [agree, setAgree] = useState(false), [confirmDocuments, setConfirmDocuments] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState<string | null>(null), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({}), [file, setFile] = useState<File | null>(null);
  const [handoff, setHandoff] = useState<{ url: string; expires: string } | null>(null), [done, setDone] = useState(false), [expired, setExpired] = useState(false);
  const generation = useRef(0), alive = useRef(true), busyRef = useRef(false), selectedRef = useRef(false), camera = useRef<HTMLInputElement>(null), library = useRef<HTMLInputElement>(null);
  const autoChecked = useRef<File | null>(null);
  const documentCamera = { or: useRef<HTMLInputElement>(null), cr: useRef<HTMLInputElement>(null) }, documentLibrary = { or: useRef<HTMLInputElement>(null), cr: useRef<HTMLInputElement>(null) };
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);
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
    if (!session) throw new Error('Send the verification code first.');
    return jsonRequest<T>(`/api/registration/sessions/${session.id}${suffix}`, { ...options, headers: { Accept: 'application/json', 'X-Registration-Key': session.key, ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers } }, timeout);
  };
  const emailInput = registrationEmail(email, personalEmail), normalized = emailInput.email;
  const emailChanged = !!session && !!status && normalized !== status.email;
  /** Send OTP. A changed email discards the previous draft and starts a new one. */
  const sendCode = () => act(async () => {
    if (!normalized) throw new Error(emailInput.error || 'Enter the email address registered with the school.');
    if (session && !emailChanged) { const r = await call<{ message: string }>('/code', { method: 'POST', body: '{}' }); setMessage(r.message); setCode(''); return; }
    if (session) { try { await call('', { method: 'DELETE' }); } catch { /* an expired draft needs no cancellation */ } }
    const r = await jsonRequest<{ session_id: string; owner_key: string; data: Status; message: string }>('/api/registration/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: normalized }) }, 30000);
    if (!alive.current) return;
    setSession({ id: r.session_id, key: r.owner_key }); setStatus(r.data); setMessage(r.message); setCode(''); setStep(0); setExpired(false);
  });
  const verify = () => act(async () => {
    const r = await call<{ data: Status; message: string }>('/verify', { method: 'POST', body: JSON.stringify({ code }) });
    setStatus(r.data); setCode('');
    if (r.data.identity?.status === 'ready') { setMessage(''); setStep(1); } else setMessage(r.message);
  });
  const choose = (chosen?: File) => {
    if (!chosen || busyRef.current) return;
    if (validateFile(chosen, IMAGE_ACCEPT)) { setError('Choose a JPG or PNG photo of 5 MB or smaller.'); return; }
    setFile(chosen); selectedRef.current = true; setError(''); setMessage('');
    // A new selection cannot silently reuse a previous passed result.
    setStatus(s => s ? { ...s, license: null } : s);
  };
  const checkPhoto = () => act(async () => {
    if (!file) throw new Error('Take or choose a license photo first.');
    setUploading('license'); setHandoff(null); const body = new FormData(); body.append('license_file', file);
    try { const r = await uploadJson<{ data: Status }>(`/api/registration/sessions/${session!.id}/license`, body, { 'X-Registration-Key': session!.key }, setUploadProgress); setStatus(r.data); setFile(null); selectedRef.current = false; }
    finally { setUploading(null); }
  });
  useEffect(() => {
    if (file && !busy && autoChecked.current !== file) { autoChecked.current = file; void checkPhoto(); }
    // OCR starts automatically once per newly captured/selected photo; retries remain an explicit action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, busy]);
  const uploadDocument = (kind: 'or' | 'cr', chosen?: File) => {
    if (!chosen) return;
    if (validateFile(chosen, IMAGE_ACCEPT)) { setError('Choose a JPG or PNG photo of 5 MB or smaller.'); return; }
    void act(async () => {
      setUploading(kind); const body = new FormData(); body.append('document_type', kind); body.append('document', chosen);
      try { const r = await uploadJson<{ data: Status; message: string | null }>(`/api/registration/sessions/${session!.id}/vehicle-documents`, body, { 'X-Registration-Key': session!.key }, setUploadProgress); setStatus(r.data); setMessage(''); }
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
    if (session && !expired) { try { await call('', { method: 'DELETE' }); } catch { /* already gone */ } }
    try { window.sessionStorage.removeItem(DRAFT_KEY); } catch {}
    setSession(null); setStatus(null); setStep(0); setHandoff(null); setExpired(false); setFile(null); selectedRef.current = false; setPassword(''); setConfirmation(''); setAgree(false); setConfirmDocuments(false); setCode(''); setMessage('Enter your school-registered email to start again.');
  });
  const submit = () => act(async () => {
    if (!session || status?.license?.status !== 'passed' || !status.vehicle?.ready) throw new Error('Complete every step before submitting your registration.');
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
        setSession(saved); setStatus(r.data); const fields = registrationEmailFields(r.data.email); setEmail(fields.value); setPersonalEmail(fields.personal);
        const ready = r.data.identity?.status === 'ready';
        setStep(!ready ? 0 : r.data.license?.status === 'passed' && r.data.vehicle?.ready ? 2 : 1);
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
  const verified = !!status?.email_verified && !emailChanged;
  const documentsReady = license?.status === 'passed' && !!vehicle?.ready && !working && !file;
  const licenseState: 'none' | 'ok' | 'problem' = !license ? 'none' : license.status === 'passed' ? 'ok' : 'problem';
  const licenseMessage = !license ? '' : license.status === 'passed' ? 'License checked. Name matches your school record.' : `${license.message}${['retake', 'unavailable'].includes(license.status) ? ` ${ASSISTANCE}` : ''}`;
  const show = (value: string | number | null | undefined) => value === null || value === undefined || value === '' ? 'Not read' : String(value);
  if (restoringDraft) return <p role="status" className="text-sm">Checking saved registration…</p>;
  if (restoreError) return <div className="pass-registration space-y-4"><p role="alert" className="text-sm text-red-700">{restoreError}</p><button type="button" onClick={() => setResumeAttempt(v => v + 1)} data-variant="primary" className="pass-button rounded-xl bg-blue-800 p-3 text-white">Retry saved registration</button><button type="button" onClick={() => { try { window.sessionStorage.removeItem(DRAFT_KEY); } catch {} setRestoreError(''); }} className="ml-3 rounded-xl border p-3">Start a new draft</button></div>;
  if (done || status?.completed) return <div className="pass-registration space-y-4 text-center"><ShieldCheck className="mx-auto text-emerald-600" size={44} /><h2 className="text-xl font-semibold text-slate-900">Registration Successful</h2>
    <p className="text-sm text-slate-600">{result?.rfid_message ?? 'Your RFID sticker has not yet been assigned. Please visit the PASS Admin office to claim your RFID sticker.'}</p>
    <p className="mx-auto inline-block rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-900">RFID Status: {result?.rfid_status === 'assigned' ? 'Assigned' : 'Not Assigned'}</p>
    <button type="button" data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white" onClick={onBackToLogin}>Go to sign in</button></div>;
  return <div className="pass-registration space-y-5">
    <ol className="grid grid-cols-3 gap-2" aria-label="Registration progress">{REGISTRATION_STEPS.map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined} className={`text-xs ${i === step ? 'text-blue-800 font-semibold' : 'text-slate-500'}`}><span className={`mb-2 flex h-7 w-7 items-center justify-center rounded-full ${i <= step ? 'bg-blue-700 text-white' : 'bg-slate-100'}`}>{i < step ? <Check size={14} /> : i + 1}</span>{label}</li>)}</ol>
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}{Object.values(errors).length > 0 && <ul className="mt-2 list-disc pl-5">{Object.entries(errors).filter(([k]) => !['email', 'code'].includes(k)).map(([k, value]) => <li key={k}>{value}</li>)}</ul>}</div>}
    {busy && uploadProgress !== null && <div role="status" aria-live="polite" className="space-y-1 text-sm text-blue-800"><p>{uploadProgress < 100 ? `Uploading photo: ${uploadProgress}%` : 'Photo uploaded. Waiting for the server check…'}</p><progress aria-label="Photo upload" max={100} value={uploadProgress} className="w-full" /></div>}
    {message && <p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    {expired ? <button type="button" data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white" onClick={restart} disabled={busy}>Start a new registration</button> : <>
    {step === 0 && <form onSubmit={e => { e.preventDefault(); if (session && !emailChanged && !verified) void verify(); }} className="space-y-4">
      <h2 className="font-semibold text-slate-900">Identity verification</h2>
      <p className="text-sm text-slate-600">Your details come from the school records.</p>
      <label className="block text-sm font-medium text-slate-700">Email Address
        {personalEmail
          ? <input className={`${input} mt-1`} value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="name@example.com" required maxLength={255} autoComplete="email" disabled={busy || verified} aria-invalid={!!errors.email || !!emailInput.error} />
          : <span className={`mt-1 flex items-stretch overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-blue-600 ${busy || verified ? 'opacity-60' : ''}`}>
              <input className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm focus:outline-none" value={email} onChange={e => setEmail(e.target.value.replace(/@dyci\.edu\.ph\s*$/i, ''))} type="text" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="lastname.firstname.college" required maxLength={80} autoComplete="username" disabled={busy || verified} aria-invalid={!!errors.email || !!emailInput.error} aria-describedby="registration-email-domain" />
              <span id="registration-email-domain" className="flex items-center border-l border-slate-200 bg-slate-50 px-3 text-sm text-slate-600">@{INSTITUTION_DOMAIN}</span>
            </span>}
        {(errors.email || (email.trim() && emailInput.error)) && <span className="block text-xs text-red-600 mt-1">{errors.email || emailInput.error}</span>}</label>
      {!verified && <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={personalEmail} disabled={busy} onChange={e => { const fields = registrationEmailFields(normalized); setPersonalEmail(e.target.checked); setEmail(e.target.checked ? normalized : fields.personal ? '' : fields.value); }} />Use registered personal email</label>}
      {!verified && <button type="button" onClick={() => void sendCode()} disabled={busy || !normalized} className="w-full rounded-xl border border-blue-200 p-3 text-sm font-semibold text-blue-800 disabled:opacity-50">{busy && !code ? 'Checking school records…' : session && !emailChanged ? 'Resend OTP' : 'Send OTP'}</button>}
      {!verified && <label className="block text-sm">Verification code (OTP)<input className={`${input} mt-1 tracking-widest`} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" disabled={busy || !session || emailChanged} aria-invalid={!!errors.code} />{errors.code && <span className="block text-xs text-red-600 mt-1">{errors.code}</span>}</label>}
      {emailChanged && <p className="text-xs text-amber-800">You changed the email. Send a new OTP to this address to continue.</p>}
      {verified && identity && identity.status !== 'ready' && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-950"><p className="text-sm">{identity.message}</p></div>}
      {verified && identity?.status === 'ready' && <p role="status" className="text-sm text-emerald-700"><Check size={16} className="mr-1 inline" />Email verified.</p>}
      {verified ? <button type="button" disabled={identity?.status !== 'ready'} onClick={() => { setMessage(''); setStep(1); }} data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">Next</button>
        : <button disabled={busy || !session || emailChanged || code.length !== 6} data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">{busy && code.length === 6 ? 'Verifying…' : 'Next'}</button>}
    </form>}
    {step === 1 && <div className="space-y-4"><h2 className="font-semibold text-slate-900">Document upload</h2><p className="text-sm text-slate-600">Upload clear photos of your driver’s license and the current OR and CR of the vehicle you will park. Each document is read automatically after upload; you can replace any of them.</p>
      <section className="rounded-xl border border-slate-200 p-4 space-y-3" aria-label="Driver’s license">
        <p className="text-sm font-semibold text-slate-900">Driver’s license</p>
        <p className="text-xs text-slate-500">Front side. Keep all four corners visible, hold the camera parallel to the card and avoid glare.</p>
        <input ref={camera} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} /><input aria-label="Driver’s license upload" ref={library} type="file" accept="image/jpeg,image/png" hidden onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        <div className="grid grid-cols-2 gap-2"><button type="button" disabled={working} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => camera.current?.click()}><Camera size={18} className="mx-auto mb-1" />Take photo</button><button type="button" disabled={working} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => library.current?.click()}>{license ? 'Replace' : 'Upload'}</button></div>
        <UploadStatus working={uploading === 'license' || (!!status?.license_processing && !uploading)} state={licenseState} message={licenseMessage} />
        {file && !working && license === null && <button type="button" onClick={checkPhoto} data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-50">Check this photo</button>}
        <button type="button" disabled={working || !!file} onClick={createLink} className="flex items-center gap-2 text-sm text-blue-700 disabled:opacity-50"><Smartphone size={18} />Continue on another device</button>
        {handoff && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3"><p className="text-sm">Scan with your phone camera. It will only upload the photo to this registration.</p><QrCode value={handoff.url} size={180} label="Temporary PASS license capture link" /><p className="text-xs text-slate-600">{Date.parse(handoff.expires) > now ? `Expires in ${Math.ceil((Date.parse(handoff.expires) - now) / 60000)} minute(s).` : 'This link has expired. Generate a new link.'}</p>{['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname) && <p role="alert" className="text-sm text-rose-800">This page uses a localhost address. For a phone link, open PASS using your laptop’s Wi-Fi IP address instead, then create a new link.</p>}<button type="button" className="text-sm text-blue-700" onClick={() => { if (!navigator.clipboard) { setError('Select and copy the temporary link below, or scan the QR with your phone.'); return; } void navigator.clipboard.writeText(handoff.url).then(() => setMessage('Temporary link copied. Share it only with your own device.')).catch(() => setError('Select and copy the temporary link below, or scan the QR with your phone.')); }}>Copy temporary link</button><input aria-label="Temporary photo link" className={`${input} text-xs`} readOnly value={handoff.url} autoComplete="off" spellCheck={false} onFocus={e => e.currentTarget.select()} /><button type="button" disabled={busy} onClick={cancelLink} className="block text-sm text-rose-700">Cancel this phone link</button></div>}
      </section>
      <section className="rounded-xl border border-slate-200 p-4 space-y-3" aria-label="Vehicle documents">
        <p className="text-sm font-semibold text-slate-900">Vehicle documents</p>
        <div className="grid gap-3 sm:grid-cols-2">{(['or', 'cr'] as const).map(kind => { const doc = vehicle?.documents[kind]; return <div key={kind} className="space-y-2">
          <p className="text-sm text-slate-700">{DOCUMENTS[kind]}</p>
          <input aria-label={`${DOCUMENTS[kind]} camera`} ref={documentCamera[kind]} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={e => { uploadDocument(kind, e.target.files?.[0]); e.target.value = ''; }} /><input aria-label={`${DOCUMENTS[kind]} upload`} ref={documentLibrary[kind]} type="file" accept="image/jpeg,image/png" hidden onChange={e => { uploadDocument(kind, e.target.files?.[0]); e.target.value = ''; }} />
          <div className="grid grid-cols-2 gap-2"><button type="button" disabled={busy} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => documentCamera[kind].current?.click()}><Camera size={18} className="mx-auto mb-1" />Take photo</button><button type="button" disabled={busy} className="rounded-xl border border-blue-200 p-3 text-sm text-blue-800 disabled:opacity-50" onClick={() => documentLibrary[kind].current?.click()}>{doc ? 'Replace' : 'Upload'}</button></div>
          <UploadStatus working={uploading === kind} state={!doc ? 'none' : doc.status === 'read' ? 'ok' : 'problem'} message={!doc ? '' : doc.status === 'read' ? 'Document read.' : `${doc.message ?? 'Retake the document.'}${doc.status === 'retake' ? ` ${ASSISTANCE}` : ''}`} />
        </div>; })}</div>
        {vehicle?.documents.or?.status === 'read' && vehicle.documents.cr?.status === 'read' && (vehicle.ready
          ? <p role="status" className="text-sm text-emerald-700"><Check size={16} className="mr-1 inline" />OR and CR checked and combined into one vehicle record.</p>
          : <div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950"><ul className="list-disc pl-5">{vehicle.problems.map(p => <li key={p}>{p}</li>)}</ul></div>)}
        <p className="text-xs text-slate-500">The registered owner’s name is not required to match yours.</p>
      </section>
      <p className="text-xs text-slate-500">JPG or PNG · up to 5 MB each. Details are read from the documents and cannot be typed or edited. These checks confirm readability and consistency only, not official LTO verification.</p>
      <button type="button" disabled={!documentsReady} onClick={() => { setMessage(''); setStep(2); }} data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">Next</button>
      <button type="button" className="text-sm text-blue-700" onClick={() => setStep(0)} disabled={busy}>Back</button>
    </div>}
    {step === 2 && <form onSubmit={e => { e.preventDefault(); void submit(); }} className="space-y-4"><h2 className="font-semibold text-slate-900">Review & submit</h2>
      <p className="text-sm text-slate-600">These details come from the school records and your documents and cannot be edited here. Contact the Registrar (students) or HR office (employees) if your school information is wrong.</p>
      {record && <><p className="text-sm font-semibold text-slate-700">Institutional information</p><Details rows={[['Full name', record.full_name || 'Not provided'], ['Registered email', status?.email ?? ''], ['User type', USER_TYPES[record.user_type]],
        [IDENTIFIER[record.user_type][1], recordValue(record, IDENTIFIER[record.user_type][0])], ...RECORD_FIELDS[record.user_type].map(([key, label]) => [label, recordValue(record, key)] as [string, string])]} /></>}
      {license && <><p className="text-sm font-semibold text-slate-700">Driver’s license</p><Details rows={[['License number', show(license.fields.license_number)], ['Expiration date', show(license.fields.expiry_date)], ['Name matching', license.checks.name_match?.result === 'pass' ? 'Matches your school record' : 'Not matched']]} /></>}
      {vehicle && <><p className="text-sm font-semibold text-slate-700">Vehicle information</p><Details rows={[['Plate number', show(vehicle.summary.plate_number)], ['Vehicle type', show(vehicle.summary.vehicle_type)], ['Model', show([vehicle.summary.make, vehicle.summary.model].filter(Boolean).join(' '))], ['Registration valid until', show(vehicle.summary.registration_valid_until)]]} /></>}
      <label className="block text-sm font-medium">Choose password<input className={`${input} mt-1`} type="password" minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} /></label>
      <label className="block text-sm font-medium">Confirm password<input className={`${input} mt-1`} type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} required disabled={busy} /></label>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={confirmDocuments} required onChange={e => setConfirmDocuments(e.target.checked)} disabled={busy} className="mt-1" />I confirm the driver’s license, OR and CR I uploaded are genuine and current, and that I am the license holder.</label>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={agree} required onChange={e => setAgree(e.target.checked)} disabled={busy} className="mt-1" />I agree to the PASS privacy notice and campus parking policy, and to the use of my school record and these documents for registration and parking access checks.</label>
      <p className="text-xs text-slate-500">Every check is repeated when you submit. If all pass, your account is activated immediately. Claim your RFID sticker afterwards at the PASS Admin office.</p>
      <button disabled={busy || !agree || !confirmDocuments || password.length < 8 || confirmation !== password} data-variant="primary" className="pass-button w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-40">{busy ? 'Submitting registration…' : 'Submit Registration'}</button>
      <button type="button" className="text-sm text-blue-700" onClick={() => setStep(1)} disabled={busy}>Back</button></form>}
    {session && <button type="button" onClick={restart} disabled={busy || !!status?.license_processing} className="flex items-center gap-2 text-xs text-slate-600 disabled:opacity-50"><RefreshCw size={14} />Use a different email / restart</button>}
    </>}
    <div className="flex justify-between border-t pt-4 text-sm"><button type="button" onClick={onBackToLogin} disabled={busy} className="text-blue-700">Back to sign in</button>{onExit && <button type="button" onClick={onExit} disabled={busy} className="text-slate-500">Exit</button>}</div>
  </div>;
}
