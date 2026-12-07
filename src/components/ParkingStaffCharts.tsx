import React, { useCallback, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Card, Select } from './ui';
import { apiRequest } from '../lib/apiClient';
import { useLiveLoad } from '../lib/liveSync';

const PERIODS = [[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days']] as const;
const SERIES = [
  { key: 'entries', label: 'Entries', color: '#10B981' },
  { key: 'exits', label: 'Exits', color: '#2563EB' },
] as const;
type Series = typeof SERIES[number]['key'];
type ChartData = {
  activity: { label: string; entries: number; exits: number }[];
  denied_reasons: { reason: string; total: number }[];
};

export default function ParkingStaffCharts() {
  const [days, setDays] = useState(1);
  const [method, setMethod] = useState('all');
  return <section aria-label="Staff parking charts" className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <div role="group" aria-label="Chart period" className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}
          className={`min-h-9 rounded-lg px-3 text-sm ${days === value ? 'bg-white font-semibold text-[#132A4A] shadow-sm' : 'text-slate-500'}`}>{label}</button>)}
      </div>
      <Select label="Access method" value={method} onChange={event => setMethod(event.target.value)}>
        <option value="all">All methods</option><option value="rfid">RFID</option><option value="qr">Visitor QR</option><option value="manual">Staff override</option>
      </Select>
    </div>
    <ChartResults key={`${days}-${method}`} days={days} method={method} />
  </section>;
}

function ChartResults({ days, method }: { days: number; method: string }) {
  const [data, setData] = useState<ChartData | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState<Series[]>([]);
  const load = useCallback(() => apiRequest<ChartData>(`/api/parking/dashboard/charts?${new URLSearchParams({ days: String(days), method })}`), [days, method]);
  const refresh = useLiveLoad(load, ['parking'], setData, setError, true);
  const activity = data?.activity.some(bucket => bucket.entries || bucket.exits);
  const reasons = data?.denied_reasons ?? [];
  const state = (message: string) => <p role="status" className="py-10 text-center text-sm text-slate-500">{message}</p>;

  return <>
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {data ? 'Showing the last loaded charts. ' : ''}{error}
      <Button size="sm" variant="outline" onClick={() => void refresh()} className="ml-2">Retry</Button>
    </div>}
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="min-w-0 p-4 sm:p-5">
        <h3 className="mb-3 font-semibold text-slate-700">Entry and Exit Activity</h3>
        {!data ? (!error && state('Loading activity\u2026')) : !activity ? state('No successful entries or exits for this selection.') : <>
          {hidden.length === SERIES.length ? state('Select a series to display it.') : <ResponsiveContainer width="100%" height={192}>
            <BarChart data={data.activity} margin={{ left: 0, right: 8 }}>
              <CartesianGrid vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} minTickGap={12} />
              <YAxis allowDecimals={false} width={32} tick={{ fontSize: 11 }} />
              <Tooltip />
              {SERIES.map(series => <Bar key={series.key} dataKey={series.key} name={series.label} fill={series.color} hide={hidden.includes(series.key)} radius={[4, 4, 0, 0]} />)}
            </BarChart>
          </ResponsiveContainer>}
          <div role="group" aria-label="Activity chart legend" className="flex justify-center gap-3">
            {SERIES.map(series => <button key={series.key} type="button" aria-pressed={!hidden.includes(series.key)}
              className={`inline-flex min-h-10 items-center gap-2 px-2 text-xs text-slate-600 ${hidden.includes(series.key) ? 'line-through' : ''}`}
              onClick={() => setHidden(values => values.includes(series.key) ? values.filter(value => value !== series.key) : [...values, series.key])}>
              <span className="size-2.5 rounded-full" style={{ backgroundColor: series.color }} />{series.label}
            </button>)}
          </div>
        </>}
      </Card>
      <Card className="min-w-0 p-4 sm:p-5">
        <h3 className="mb-3 font-semibold text-slate-700">Denied Access Reasons</h3>
        {!data ? (!error && state('Loading denial reasons\u2026')) : !reasons.length ? state('No denied access for this selection.') :
          <div className="max-h-60 overflow-y-auto">
            <ResponsiveContainer width="100%" height={Math.max(110, 32 * reasons.length + 32)}>
              <BarChart data={reasons} layout="vertical" margin={{ right: 12 }}>
                <CartesianGrid horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="reason" width={125} tick={{ fontSize: 11 }} tickFormatter={reason => reason.length > 19 ? `${reason.slice(0, 18)}\u2026` : reason} />
                <Tooltip />
                <Bar dataKey="total" name="Denied attempts" fill="#EF4444" maxBarSize={20} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
      </Card>
    </div>
  </>;
}
