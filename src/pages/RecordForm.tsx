import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useTitle } from '../components/Layout';
import { Err, LoadError } from '../components/common';
import { isSegment, type RecordRow } from '../types';
import { useApi } from '../useApi';

const TITLES = { college: 'college student', shs: 'senior high school student', employees: 'employee' };
type Values = Record<string, string>;

function initial(record: RecordRow | null): Values {
  const p: Record<string, unknown> = { ...(record?.student ?? {}), ...(record?.employee ?? {}) };
  const v: Values = { first_name: '', middle_name: '', last_name: '', suffix: '', email: '', status: 'active', status_reason: '', test_account: '',
    student_number: '', college_department: '', program: '', year_level: '1', lrn: '', grade_level: '11', track: '', strand: '',
    employee_number: '', department: '', position: '', employee_category: 'faculty' };
  if (!record) return v;
  for (const k of Object.keys(v)) {
    const value = k in record ? (record as unknown as Record<string, unknown>)[k] : p[k];
    if (value !== null && value !== undefined) v[k] = String(value);
  }
  v.test_account = record.record_origin === 'test_account' ? '1' : '';
  return v;
}

export default function RecordForm() {
  const { segment, id } = useParams();
  const valid = isSegment(segment);
  const { meta } = useAuth();
  const navigate = useNavigate();
  const { data, error } = useApi<{ record: RecordRow }>(valid && id ? `/records/${segment}/${id}` : null);
  const record = data?.record ?? null;
  const [v, setV] = useState<Values>(initial(null));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (record) setV(initial(record)); }, [record]);
  useTitle(`${id ? 'Edit ' : 'Add '}${valid ? TITLES[segment] : 'record'}`);

  if (!valid) return <Navigate to="/" replace />;
  if (error) return <LoadError message={error} />;
  if (id && !record) return null;
  const type = segment === 'employees' ? 'employee' : segment === 'shs' ? 'shs_student' : 'college_student';
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const input = (k: string, extra: Record<string, unknown> = {}) => <><input name={k} value={v[k]} onChange={set(k)} {...extra} /><Err messages={errors[k]} /></>;

  const fields = type === 'college_student' ? ['student_number', 'college_department', 'program', 'year_level']
    : type === 'shs_student' ? ['lrn', 'student_number', 'grade_level', 'track', 'strand'] : ['employee_number', 'department', 'position', 'employee_category'];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFailure('');
    const body: Record<string, unknown> = { test_account: v.test_account === '1' };
    for (const k of ['first_name', 'middle_name', 'last_name', 'suffix', 'email', 'status', 'status_reason', ...fields]) body[k] = v[k] === '' ? null : v[k];
    try {
      const res = await api<{ record: RecordRow; message: string }>(record ? `/records/${segment}/${record.id}` : `/records/${segment}`, { method: record ? 'PUT' : 'POST', body });
      navigate(`/records/${segment}/${res.record.id}`, { state: { flash: res.message } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) setErrors(err.errors);
      else setFailure(err instanceof ApiError ? err.message : 'The record could not be saved.');
      setBusy(false);
    }
  };

  return (
    <>
      <h1>{record ? 'Edit' : 'Add'} {TITLES[segment]} record</h1>
      <p className="sub">{record ? `Institution ID ${record.institution_id} · version ${record.record_version}. Saving a change sends a webhook to PASS.` : 'A permanent institution ID is assigned automatically.'}</p>
      {type === 'college_student' && <div className="warn">Institutional email format: <span className="mono">lastname.firstname.college@dyci.edu.ph</span></div>}
      {type === 'shs_student' && <div className="warn">Institutional email format: <span className="mono">lastname.firstname.&lt;LRN&gt;@dyci.edu.ph</span> — the 12-digit LRN in the email must match the LRN below.</div>}
      {type === 'employee' && <div className="warn">Employees usually use <span className="mono">firstname.lastname@dyci.edu.ph</span>. Non-teaching staff may be registered with a personal email (e.g. Gmail); PASS accepts it only if it is registered here.</div>}
      {failure && <LoadError message={failure} />}
      <form onSubmit={submit} className="card">
        <h2>Identity</h2>
        <div className="grid g2">
          <label>First name{input('first_name', { required: true })}</label>
          <label>Middle name (if any){input('middle_name')}</label>
          <label>Last name{input('last_name', { required: true })}</label>
          <label>Suffix<select name="suffix" value={v.suffix} onChange={set('suffix')}><option value="">None</option>
            {['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].map((s) => <option key={s}>{s}</option>)}</select><Err messages={errors.suffix} /></label>
          <label style={{ gridColumn: '1/-1' }}>{type === 'employee' ? 'Registered email' : 'Institutional email'}{input('email', { type: 'email', required: true })}</label>
          <label style={{ gridColumn: '1/-1', display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 'normal' }}>
            <input type="checkbox" name="test_account" value="1" style={{ width: 'auto', marginTop: 3 }} checked={v.test_account === '1'} onChange={(e) => setV({ ...v, test_account: e.target.checked ? '1' : '' })} />
            <span><strong>Authorized test account</strong> — this email is a real mailbox that the testing team can open (for example your institutional Outlook address). PASS will send real OTP emails to it. Any email format is accepted. Leave unchecked for fictional records.</span></label>
        </div>
        <h2 style={{ marginTop: 16 }}>{type === 'employee' ? 'Employment' : 'Enrollment'}</h2>
        <div className="grid g2">
          {type === 'college_student' && <>
            <label>Student number{input('student_number', { required: true })}</label>
            <label>College department{input('college_department', { required: true, placeholder: 'College of Computer Studies' })}</label>
            <label>Program or course{input('program', { required: true, placeholder: 'BS Information Technology' })}</label>
            <label>Year level<select name="year_level" value={v.year_level} onChange={set('year_level')} required>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>Year {y}</option>)}</select><Err messages={errors.year_level} /></label>
          </>}
          {type === 'shs_student' && <>
            <label>Learner Reference Number (LRN){input('lrn', { required: true, inputMode: 'numeric', maxLength: 12 })}</label>
            <label>Student number (if separate){input('student_number')}</label>
            <label>Grade level<select name="grade_level" value={v.grade_level} onChange={set('grade_level')} required>{[11, 12].map((g) => <option key={g} value={g}>Grade {g}</option>)}</select><Err messages={errors.grade_level} /></label>
            <label>Track{input('track', { required: true, placeholder: 'Academic' })}</label>
            <label>Strand{input('strand', { required: true, placeholder: 'STEM' })}</label>
          </>}
          {type === 'employee' && <>
            <label>Employee number{input('employee_number', { required: true })}</label>
            <label>Department or assigned office{input('department', { required: true })}</label>
            <label>Position or job designation{input('position', { required: true })}</label>
            <label>Employee category<select name="employee_category" value={v.employee_category} onChange={set('employee_category')} required>
              {Object.entries(meta?.employee_categories ?? {}).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select><Err messages={errors.employee_category} /></label>
          </>}
          <label>{type === 'employee' ? 'Employment' : 'Enrollment'} status<select name="status" value={v.status} onChange={set('status')}>
            <option value="active">Active</option><option value="inactive">Inactive</option></select></label>
          <label>Status reason (if inactive){input('status_reason', { placeholder: type === 'employee' ? 'Resigned' : 'Not enrolled this term' })}</label>
        </div>
        <div className="row" style={{ marginTop: 16 }}><button className="btn" disabled={busy}>{record ? 'Save changes' : 'Create record'}</button>
          <Link className="btn out" to={record ? `/records/${segment}/${record.id}` : `/records/${segment}`}>Cancel</Link></div>
      </form>
    </>
  );
}
