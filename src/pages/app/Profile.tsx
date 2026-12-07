import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader, Card, Button, Input, MobileInput, Modal, PasswordInput } from '../../components/ui';
import { roleLabel, useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
function ProfileFields({ fields }: { fields: [string, string | null][] }) {
  return <dl className="space-y-3">{fields.map(([label, value]) => <div key={label} className="flex flex-col sm:flex-row sm:justify-between gap-1 text-sm border-b border-slate-50 pb-2">
    <dt className="text-slate-500">{label}</dt><dd className="font-medium break-words sm:text-right sm:max-w-[65%]">{value || '\u2014'}</dd>
  </div>)}</dl>;
}

/** Every existing End User detail, read-only; fields that do not apply to the classification are left out. */
function endUserFields(data: ProfileData, role: string | null): [string, string | null][] {
  const shs = data.registration_category === 'shs';
  const fields: [string, string | null | undefined][] = [
    ['Full Name', data.name], ['Account ID', data.id_number], ['User Classification', data.classification || role],
    ['Institutional Email', data.email], ['Mobile Number', data.contact_number],
    ['LRN', data.lrn], ['Department', data.department], ['Program / Position', data.program_or_position],
    [shs ? 'Grade Level' : 'Year Level', data.year_level ? (shs ? `GRADE ${data.year_level}` : data.year_level) : null],
    ['Track / Strand', data.strand], ['Section', shs ? data.section : null], ['Account Status', data.account_status],
  ];
  return fields.filter(([label, value]) => value || ['Full Name', 'Account ID', 'Institutional Email', 'Mobile Number', 'Account Status'].includes(label)) as [string, string | null][];
}

const EMPTY_PASSWORDS = { current_password: '', password: '', password_confirmation: '' };

type ProfileData = { name: string; first_name: string; middle_name: string | null; last_name: string; suffix: string | null; email: string; id_number: string; department: string | null; contact_number: string; account_status: string; registration_category?: string | null; year_level?: string | null; section?: string | null; classification?: string | null; program_or_position?: string | null; lrn?: string | null; strand?: string | null };
/** `part` lets Admin Settings show Profile and Account Security as separate sections; the rules are unchanged. */
export default function Profile({ part, embedded = false }: { part?: 'profile' | 'security'; embedded?: boolean } = {}) {
  const { logout, user } = useAuth(), navigate = useNavigate();
  const staffProfile = user?.role === 'parking_staff' && !part;
  // Institutional End Users get the same arrangement as Parking Staff: one read-only list, then two dialogs.
  const endUserProfile = !part && !!user?.role && user.role !== 'parking_staff' && user.role !== 'admin';
  const unified = staffProfile || endUserProfile;
  const [data, setData] = useState<ProfileData | null>(null), [contact, setContact] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState(''), [revision, setRevision] = useState(0), [busy, setBusy] = useState(false);
  const [grade, setGrade] = useState(''), [section, setSection] = useState('');
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [editor, setEditor] = useState<'contact' | 'password' | null>(null);
  const [editorError, setEditorError] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController(); setError('');
    apiRequest<{ data: ProfileData }>('/api/profile', { signal: controller.signal }).then(r => { setData(r.data); setContact(r.data.contact_number); setGrade(r.data.year_level || ''); setSection(r.data.section || ''); }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [revision]);
  function openEditor(kind: 'contact' | 'password') {
    setContact(data?.contact_number ?? '');
    setGrade(data?.year_level || ''); setSection(data?.section || '');
    setPasswords(EMPTY_PASSWORDS);
    setEditorError('');
    setMessage('');
    setEditor(kind);
  }
  function closeEditor() {
    if (lock.current) return;
    setEditor(null);
    setPasswords(EMPTY_PASSWORDS);
    setEditorError('');
  }
  async function save(event: React.FormEvent, password = false) {
    event.preventDefault(); if (lock.current) return; lock.current = true; setBusy(true); setError(''); setEditorError(''); setMessage('');
    try {
      const result = await apiRequest<{ message: string }>(password ? '/api/profile/password' : '/api/profile', { method: password ? 'POST' : 'PATCH', body: password ? passwords : { contact_number: contact, ...(!staffProfile && data?.registration_category === 'shs' ? { year_level: grade, section: section.trim() } : {}) } });
      if (password) {
        setPasswords(EMPTY_PASSWORDS);
        setEditor(null);
        await logout();
        navigate('/login?password=changed', { replace: true });
      } else {
        if (unified) {
          setEditor(null);
          setData(current => current ? { ...current, contact_number: contact.trim() } : current);
        }
        setMessage(result.message);
        setRevision(v => v + 1);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to save changes.';
      if (unified) setEditorError(message);
      else setError(message);
    }
    finally { lock.current = false; setBusy(false); }
  }
  const passwordFields = <>
    {(['current_password', 'password', 'password_confirmation'] as const).map((key, i) => endUserProfile
      ? <PasswordInput key={key} label={['Current Password', 'New Password', 'Confirm New Password'][i]} autoComplete={i === 0 ? 'current-password' : 'new-password'} required minLength={i === 0 ? undefined : 8} maxLength={72} disabled={busy} value={passwords[key]} onChange={e => setPasswords(p => ({ ...p, [key]: e.target.value }))} />
      : <Input key={key} label={['Current Password', 'New Password', 'Confirm New Password'][i]} type="password" autoComplete={i === 0 ? 'current-password' : 'new-password'} required minLength={i === 0 ? undefined : 8} maxLength={72} disabled={staffProfile && busy} value={passwords[key]} onChange={e => setPasswords(p => ({ ...p, [key]: e.target.value }))} />)}
  </>;
  return <div className="max-w-3xl space-y-5 animate-fadein">{!embedded && <PageHeader title="My Profile" subtitle={unified ? undefined : "Manage your contact information and password"} />}
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700 text-sm break-words">{error}{!data && <Button variant="outline" onClick={() => setRevision(v => v + 1)}>Retry</Button>}</div>}
    {message && <p role="status" className="rounded-xl bg-green-50 p-4 text-green-800 text-sm">{message}</p>}
    {!data && !error && <p role="status">Loading your profile…</p>}
    {data && <>{unified ? <Card className="p-5 sm:p-6">
      <ProfileFields fields={staffProfile ? [
        ['Full Name', data.name], ['Account ID', data.id_number], ['Role', roleLabel('parking_staff')],
        ['Email', data.email], ['Contact Number', data.contact_number], ['Account Status', data.account_status],
        ...(data.department ? [['Department', data.department] as [string, string]] : []),
      ] : endUserFields(data, user?.role ? roleLabel(user.role) : null)} />
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => openEditor('contact')}>Edit Contact</Button>
        <Button variant="outline" onClick={() => openEditor('password')}>Update Password</Button>
      </div>
    </Card> : part !== 'security' && <Card className="p-5 sm:p-6"><h2 className="font-semibold text-[#080677] mb-4">Account Information</h2>
      <dl className="space-y-3">{[['First Name', data.first_name], ['Middle Name (optional)', data.middle_name], ['Last Name', data.last_name], ...(data.suffix ? [['Suffix', data.suffix]] : []), ['Email', data.email], ['Institutional ID', data.id_number], ['Department', data.department], ...(data.registration_category === 'shs' ? [['Grade / Year Level', data.year_level ? `GRADE ${data.year_level}` : '—'], ['Section', data.section]] : []), ['Account Status', data.account_status]].map(([k, v]) => <div key={k} className="flex flex-col sm:flex-row sm:justify-between gap-1 text-sm border-b border-slate-50 pb-2"><dt className="text-slate-500">{k}</dt><dd className="font-medium break-words sm:text-right sm:max-w-[65%]">{v || '—'}</dd></div>)}</dl>
      <p className="mt-4 text-xs text-slate-500">Contact PASS staff to correct verified identity or email details.</p>
      <form onSubmit={e => save(e)} className="mt-5 space-y-4"><MobileInput label="Contact Number" value={contact} onValueChange={setContact} required />{data.registration_category === 'shs' && <fieldset className="space-y-4 rounded-xl border border-slate-200 p-4"><legend className="px-1 text-sm font-semibold text-[#080677]">School Details</legend><div><label htmlFor="profile-grade-level" className="block text-sm font-medium text-slate-700">Grade / Year Level<span className="ml-1 text-red-600" aria-hidden="true">*</span></label><select id="profile-grade-level" required value={grade} disabled={busy} onChange={e => setGrade(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-3"><option value="">Select grade level</option><option value="11">GRADE 11</option><option value="12">GRADE 12</option></select></div><Input label="Section" value={section} onChange={e => setSection(e.target.value.toUpperCase())} required disabled={busy} maxLength={60} /></fieldset>}<Button disabled={busy} type="submit">{busy ? 'Saving…' : data.registration_category === 'shs' ? 'Save Details' : 'Save Contact'}</Button></form>
    </Card>}{!unified && part !== 'profile' && <Card className="p-5 sm:p-6"><h2 className="font-semibold text-[#080677] mb-4">Change Password</h2>
      <form onSubmit={e => save(e, true)} className="space-y-4 max-w-sm">{passwordFields}
        <p className="text-xs text-slate-500">Changing your password signs out your existing sessions.</p><Button disabled={busy} type="submit">Update Password</Button>
      </form></Card>}</>}
    {unified && <Modal open={editor !== null} onClose={closeEditor}
      title={editor === 'contact' ? 'Edit Contact' : 'Update Password'} size="sm">
      {editor && <form onSubmit={event => save(event, editor === 'password')} className="space-y-4" aria-busy={busy}>
        {editor === 'contact' ? <>
          <MobileInput label={staffProfile ? 'Contact Number' : 'Mobile Number'} value={contact} onValueChange={setContact} required disabled={busy} />
          {endUserProfile && data?.registration_category === 'shs' && <fieldset className="space-y-4 rounded-xl border border-slate-200 p-4"><legend className="px-1 text-sm font-semibold text-[#080677]">School Details</legend>
            <div><label htmlFor="profile-grade-level" className="block text-sm font-medium text-slate-700">Grade / Year Level<span className="ml-1 text-red-600" aria-hidden="true">*</span></label><select id="profile-grade-level" required value={grade} disabled={busy} onChange={e => setGrade(e.target.value)} className="mt-1.5 w-full min-h-11 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="">Select grade level</option><option value="11">GRADE 11</option><option value="12">GRADE 12</option></select></div>
            <Input label="Section" value={section} onChange={e => setSection(e.target.value.toUpperCase())} required disabled={busy} maxLength={60} /></fieldset>}
        </> : passwordFields}
        {editorError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{editorError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={closeEditor} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editor === 'contact' ? 'Save Changes' : 'Update Password'}</Button>
        </div>
      </form>}
    </Modal>}
  </div>;
}
