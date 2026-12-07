import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { query } from '../api';
import { useAuth } from '../auth';
import { useTitle } from '../components/Layout';
import { LoadError, Pager } from '../components/common';
import { ucfirst } from '../format';
import { isSegment, type Paginated, type RecordRow } from '../types';
import { useApi } from '../useApi';

const TITLES = { college: 'College Student Records', shs: 'Senior High School Student Records', employees: 'Employee Records' };
const FILTERS = ['q', 'status', 'category', 'origin', 'department'] as const;

export default function RecordsIndex() {
  const { segment } = useParams();
  const valid = isSegment(segment);
  useTitle(valid ? TITLES[segment] : 'Records');
  const { meta } = useAuth();
  const [params, setParams] = useSearchParams();
  const current = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>;
  const [form, setForm] = useState(current);
  const key = params.toString();
  useEffect(() => setForm(current), [key, segment]);
  const { data, error } = useApi<{ records: Paginated<RecordRow> }>(valid ? `/records/${segment}${query(Object.fromEntries(params))}` : null);

  if (!valid) return <Navigate to="/" replace />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setParams(Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '')));
  };
  const field = (k: keyof typeof form) => ({ name: k, value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const records = data?.records;

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h1>{TITLES[segment]}</h1><p className="sub">{records?.total ?? 0} record(s). Saving a change notifies PASS automatically.</p></div>
        <Link className="btn" to={`/records/${segment}/create`}>Add record</Link>
      </div>
      <div className="card">
        <form className="filters" onSubmit={submit}>
          <label style={{ flex: '1 1 240px' }}>Search<input {...field('q')} placeholder={`Name, email, ID, ${segment === 'employees' ? 'employee no.' : segment === 'shs' ? 'LRN' : 'student no.'}`} /></label>
          <label>Status<select {...field('status')}><option value="">All</option>{['active', 'inactive'].map((s) => <option key={s} value={s}>{ucfirst(s)}</option>)}</select></label>
          {segment === 'employees' && (
            <label>Category<select {...field('category')}><option value="">All</option>
              {Object.entries(meta?.employee_categories ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          )}
          <label>Origin<select {...field('origin')}><option value="">All</option>
            {Object.entries(meta?.origins ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {segment !== 'shs' && <label>Department<input {...field('department')} /></label>}
          <button className="btn out">Filter</button>
        </form>
        {error ? <LoadError message={error} /> : (
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>{segment === 'employees' ? 'Employee no.' : segment === 'shs' ? 'LRN' : 'Student no.'}</th>
              <th>{segment === 'employees' ? 'Department · Position' : segment === 'shs' ? 'Grade · Strand' : 'Program · Year'}</th><th>Status</th><th>Version</th></tr></thead>
            <tbody>
              {records && records.data.length === 0 && <tr><td colSpan={6} className="muted">No records match.</td></tr>}
              {records?.data.map((r) => (
                <tr key={r.id}>
                  <td><Link to={`/records/${segment}/${r.id}`}>{r.last_name}, {r.first_name}{r.middle_name ? ` ${r.middle_name}` : ''}{r.suffix ? ` ${r.suffix}` : ''}</Link>
                    <div className="muted mono">{r.institution_id}</div><span className={`pill origin-${r.record_origin}`}>{r.origin_label}</span></td>
                  <td className="mono">{r.email}</td>
                  {segment === 'employees' ? <>
                    <td className="mono">{r.employee?.employee_number}</td>
                    <td>{r.employee?.department}<div className="muted">{r.employee?.position} · {meta?.employee_categories[r.employee?.employee_category ?? ''] ?? ''}</div></td>
                  </> : segment === 'shs' ? <>
                    <td className="mono">{r.student?.lrn}</td>
                    <td>Grade {r.student?.grade_level}<div className="muted">{r.student?.track} · {r.student?.strand}</div></td>
                  </> : <>
                    <td className="mono">{r.student?.student_number}</td>
                    <td>{r.student?.program}<div className="muted">{r.student?.college_department} · Year {r.student?.year_level}</div></td>
                  </>}
                  <td><span className={`pill ${r.status}`}>{r.status}</span></td>
                  <td>v{r.record_version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {records && <Pager page={records} onPage={(n) => { const next = new URLSearchParams(params); next.set('page', String(n)); setParams(next); }} />}
      </div>
    </>
  );
}
