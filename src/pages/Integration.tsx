import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, query } from '../api';
import { useTitle } from '../components/Layout';
import { LoadError, Pager } from '../components/common';
import { fmt, ucfirst } from '../format';
import type { Delivery, LogEntry, Paginated } from '../types';
import { useApi } from '../useApi';

interface IntegrationData { deliveries: Paginated<Delivery>; logs: Paginated<LogEntry> }

export default function Integration() {
  useTitle('Integration Logs');
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const direction = params.get('direction') ?? '';
  const { data, error, reload } = useApi<IntegrationData>(`/integration${query({ status, direction, deliveries: params.get('deliveries'), logs: params.get('logs') })}`);
  const [flash, setFlash] = useState('');

  const set = (changes: Record<string, string | number>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v === '' ? next.delete(k) : next.set(k, String(v))));
    setParams(next);
  };

  const retry = async (d: Delivery) => {
    try {
      setFlash((await api<{ message: string }>(`/integration/deliveries/${d.id}/retry`, { method: 'POST' })).message);
    } catch (err) {
      setFlash(err instanceof ApiError ? err.message : 'Retry failed.');
    }
    reload();
  };

  if (error) return <LoadError message={error} />;
  if (!data) return null;
  const outcomeClass = (o: string) => (['found', 'ok', 'delivered'].includes(o) ? 'ok' : ['failed', 'unauthorized'].includes(o) ? 'bad' : '');

  return (
    <>
      {flash && <div className="flash" role="status">{flash}</div>}
      <h1>Integration Logs</h1>
      <p className="sub">Directory requests from PASS and record-change webhooks sent to PASS. Secrets, tokens, OTP codes and full emails are never logged.</p>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2>Webhook deliveries</h2>
          <form className="filters" style={{ margin: 0 }} onSubmit={(e) => e.preventDefault()}>
            <select name="status" value={status} onChange={(e) => set({ status: e.target.value, deliveries: '' })} style={{ width: 'auto' }}>
              <option value="">All statuses</option>
              {['pending', 'delivered', 'failed'].map((s) => <option key={s} value={s}>{ucfirst(s)}</option>)}
            </select>
          </form>
        </div>
        <table>
          <thead><tr><th>Event</th><th>Record</th><th>Status</th><th>Attempts · last code</th><th>Next retry</th><th></th></tr></thead>
          <tbody>
            {data.deliveries.data.length === 0 ? <tr><td colSpan={6} className="muted">No deliveries.</td></tr> : data.deliveries.data.map((d) => (
              <tr key={d.id}><td className="mono">{d.event}<div className="muted">{d.event_id}</div></td><td className="mono">{d.institution_id} · v{d.record_version}</td>
                <td><span className={`pill ${d.status}`}>{d.status}</span>{d.last_error && <div className="err">{d.last_error}</div>}</td>
                <td>{d.attempts} · {d.last_status_code ?? '—'}</td><td>{d.next_retry_at ? fmt(d.next_retry_at) : '—'}</td>
                <td className="right">{d.status !== 'delivered' && <button className="btn sm out" onClick={() => retry(d)}>Retry now</button>}</td></tr>
            ))}
          </tbody>
        </table>
        <Pager page={data.deliveries} onPage={(n) => set({ deliveries: n })} />
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2>Request log</h2>
          <form className="filters" style={{ margin: 0 }} onSubmit={(e) => e.preventDefault()}>
            <select name="direction" value={direction} onChange={(e) => set({ direction: e.target.value, logs: '' })} style={{ width: 'auto' }}>
              <option value="">Incoming and outgoing</option>
              <option value="incoming">Incoming API requests</option>
              <option value="outgoing">Outgoing webhooks</option>
            </select>
          </form>
        </div>
        <table>
          <thead><tr><th>When</th><th>Direction</th><th>Request</th><th>HTTP</th><th>Outcome</th><th>Reference</th><th>ms</th></tr></thead>
          <tbody>
            {data.logs.data.length === 0 ? <tr><td colSpan={7} className="muted">No requests yet.</td></tr> : data.logs.data.map((l) => (
              <tr key={l.id}><td>{fmt(l.created_at, { seconds: true })}</td><td>{l.direction} {l.channel}</td><td className="mono">{l.method} {l.endpoint}</td>
                <td>{l.status_code ?? '—'}</td><td><span className={`pill ${outcomeClass(l.outcome)}`}>{l.outcome}</span></td>
                <td className="mono">{l.reference}</td><td>{l.duration_ms}</td></tr>
            ))}
          </tbody>
        </table>
        <Pager page={data.logs} onPage={(n) => set({ logs: n })} />
      </div>
    </>
  );
}
