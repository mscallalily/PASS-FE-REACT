import { Link } from 'react-router-dom';
import { useTitle } from '../components/Layout';
import { LoadError } from '../components/common';
import { fmt } from '../format';
import type { Delivery, LogEntry } from '../types';
import { useApi } from '../useApi';

interface DashboardData {
  stats: Record<'college' | 'shs' | 'employees' | 'active' | 'inactive' | 'demo' | 'test_accounts', number>;
  integration: { api_configured: boolean; webhook_configured: boolean; last_api_call: LogEntry | null; last_delivery: Delivery | null; failed: number; pending: number };
  deliveries: Delivery[];
}

export default function Dashboard() {
  useTitle('Dashboard');
  const { data, error } = useApi<DashboardData>('/dashboard');
  if (error) return <LoadError message={error} />;
  if (!data) return null;
  const { stats, integration, deliveries } = data;
  const configured = (ok: boolean) => <span className={`pill ${ok ? 'ok' : 'bad'}`}>{ok ? 'Configured' : 'Missing'}</span>;

  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">Fictional institutional records used to demonstrate the PASS registration integration.</p>

      <div className="grid g4">
        <div className="card stat"><b>{stats.college}</b><span>College students</span></div>
        <div className="card stat"><b>{stats.shs}</b><span>Senior high school students</span></div>
        <div className="card stat"><b>{stats.employees}</b><span>Employees (all categories)</span></div>
        <div className="card stat"><b>{stats.active}</b><span>Active records</span></div>
        <div className="card stat"><b>{stats.inactive}</b><span>Inactive records</span></div>
        <div className="card stat"><b>{stats.demo}</b><span>Fictional demo records (non-deliverable .test / .example emails)</span></div>
        <div className="card stat"><b>{stats.test_accounts}</b><span>Authorized test accounts (real mailboxes)</span></div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h2>API integration status</h2>
          <dl className="kv">
            <dt>Lookup API key</dt><dd>{configured(integration.api_configured)}</dd>
            <dt>PASS webhook</dt><dd>{configured(integration.webhook_configured)}</dd>
            <dt>Last API request</dt><dd>{integration.last_api_call
              ? `${fmt(integration.last_api_call.created_at, { year: true })} · HTTP ${integration.last_api_call.status_code ?? ''} · ${integration.last_api_call.outcome}`
              : <span className="muted">None yet</span>}</dd>
            <dt>Last webhook</dt><dd>{integration.last_delivery
              ? <>{fmt(integration.last_delivery.updated_at, { year: true })} · <span className={`pill ${integration.last_delivery.status}`}>{integration.last_delivery.status}</span></>
              : <span className="muted">None yet</span>}</dd>
            <dt>Failed / pending</dt><dd>{integration.failed} failed · {integration.pending} pending</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Recent webhook deliveries</h2>
          {deliveries.length === 0 ? <p className="muted">No deliveries yet.</p> : <>
            <table><thead><tr><th>Event</th><th>Record</th><th>Status</th><th>When</th></tr></thead><tbody>
              {deliveries.map((d) => (
                <tr key={d.id}><td className="mono">{d.event}</td><td className="mono">{d.institution_id} · v{d.record_version}</td>
                  <td><span className={`pill ${d.status}`}>{d.status}</span></td><td>{fmt(d.updated_at)}</td></tr>
              ))}
            </tbody></table>
            <p style={{ marginTop: 10 }}><Link to="/integration">View all integration logs →</Link></p>
          </>}
        </div>
      </div>
    </>
  );
}
