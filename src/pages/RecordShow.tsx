import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useTitle } from '../components/Layout';
import { LoadError } from '../components/common';
import { fmt } from '../format';
import { isSegment, type Delivery, type RecordRow } from '../types';
import { useApi } from '../useApi';

interface ShowData { record: RecordRow; integration: Record<string, string | number | null>; missing: string[]; type_label: string; deliveries: Delivery[] }

export default function RecordShow() {
  const { segment, id } = useParams();
  const valid = isSegment(segment);
  const { meta } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { data, error, reload } = useApi<ShowData>(valid ? `/records/${segment}/${id}` : null);
  const [reason, setReason] = useState('');
  useTitle(data?.record.full_name ?? 'Record');

  if (!valid) return <Navigate to="/" replace />;
  if (error) return <LoadError message={error} />;
  if (!data) return null;
  const { record, integration: d, missing, deliveries } = data;
  const flash = (message: string) => navigate(location.pathname, { replace: true, state: { flash: message } });

  const setStatus = async (e: FormEvent) => {
    e.preventDefault();
    const status = record.status === 'active' ? 'inactive' : 'active';
    try {
      flash((await api<{ message: string }>(`/records/${segment}/${record.id}/status`, { method: 'POST', body: { status, status_reason: status === 'inactive' ? reason || null : null } })).message);
      setReason('');
    } catch (err) {
      flash(err instanceof ApiError ? err.message : 'The status could not be changed.');
    }
    reload();
  };

  const retry = async (delivery: Delivery) => {
    try {
      flash((await api<{ message: string }>(`/integration/deliveries/${delivery.id}/retry`, { method: 'POST' })).message);
    } catch (err) {
      flash(err instanceof ApiError ? err.message : 'Retry failed.');
    }
    reload();
  };

  const labels: [string, string][] = [['student_number', 'Student number'], ['lrn', 'LRN'], ['department', record.is_employee ? 'Department / office' : 'College department'],
    ['program', 'Program'], ['year_level', 'Year level'], ['grade_level', 'Grade level'], ['track', 'Track'], ['strand', 'Strand'], ['employee_number', 'Employee number'],
    ['position', 'Position'], ['employee_category', 'Employee category']];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h1>{record.full_name}</h1><p className="sub mono">{record.institution_id} · version {record.record_version} · {data.type_label} · <span className={`pill origin-${record.record_origin}`}>{record.origin_label}</span></p></div>
        <div className="row">
          <Link className="btn out" to={`/records/${segment}/${record.id}/edit`}>Edit</Link>
          <form onSubmit={setStatus} className="row">
            {record.status === 'active' ? <>
              <input name="status_reason" placeholder="Reason (optional)" style={{ width: 180, margin: 0 }} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={150} />
              <button className="btn danger">Deactivate</button>
            </> : <button className="btn">Reactivate</button>}
          </form>
        </div>
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>Record shared with PASS</h2>
          <dl className="kv">
            <dt>Status</dt><dd><span className={`pill ${record.status}`}>{record.status}</span>{record.status_reason ? ` · ${record.status_reason}` : ''}</dd>
            <dt>{record.is_employee ? 'Registered email' : 'Institutional email'}</dt><dd className="mono">{record.email}</dd>
            {labels.filter(([k]) => d[k] !== null && d[k] !== undefined).map(([k, label]) => (
              <Pair key={k} label={label} value={k === 'employee_category' ? (meta?.employee_categories[String(d[k])] ?? String(d[k])) : String(d[k])} />
            ))}
            <dt>Last updated</dt><dd>{fmt(record.updated_at, { year: true })}</dd>
          </dl>
          {missing.length > 0 && <div className="warn" style={{ marginTop: 12 }}>Incomplete for PASS registration: {missing.join(', ')}.</div>}
        </div>
        <div className="card">
          <h2>Webhook deliveries for this record</h2>
          {deliveries.length === 0 ? <p className="muted">None yet.</p> : (
            <table><thead><tr><th>Event</th><th>Version</th><th>Status</th><th></th></tr></thead><tbody>
              {deliveries.map((x) => (
                <tr key={x.id}><td className="mono">{x.event}<div className="muted">{x.event_id}</div></td><td>v{x.record_version}</td>
                  <td><span className={`pill ${x.status}`}>{x.status}</span>{x.last_error && <div className="err">{x.last_error}</div>}</td>
                  <td className="right">{x.status !== 'delivered' && <button className="btn sm out" onClick={() => retry(x)}>Retry</button>}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
      <p><Link to={`/records/${segment}`}>← Back to the list</Link></p>
    </>
  );
}

const Pair = ({ label, value }: { label: string; value: string }) => <><dt>{label}</dt><dd>{value}</dd></>;
