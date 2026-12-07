import React, { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest } from '../lib/apiClient';
import { Button, Card } from './ui';

type Period = 'day' | 'week' | 'month';
type UsageBucket = { label: string; date_from: string; date_to: string; cars: number; motorcycles: number; total: number };
export type Slice = { key: string; label: string; value: number };
type ChartData = { range: { period: Period; date_from: string; date_to: string }; usage: UsageBucket[]; vehicle_types: Slice[]; users: Slice[]; rfid: Slice[] };

// Validated categorical order (colorblind-safe, fixed per entity; never re-assigned when a series is hidden).
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];
const VEHICLE_COLOR: Record<string, string> = { car: SERIES[0], motorcycle: SERIES[1] };
const RFID_COLOR: Record<string, string> = { available: SERIES[0], assigned: SERIES[1], issued: SERIES[2], inactive: SERIES[3], revoked: SERIES[4] };
const PERIODS: [Period, string][] = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
export const TOOLTIP_STYLE = { borderRadius: 12, border: 'none', boxShadow: '0 4px 20px rgba(0,0,0,0.1)', fontSize: 12 };
export const AXIS = { fontSize: 11, fill: '#64748b' };

function ChartCard({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return <Card className="p-6"><h3 className="font-semibold text-slate-700">{title}</h3><p className="mb-4 text-xs text-slate-400">{sub}</p>{children}</Card>;
}

export function ChartState({ children }: { children: ReactNode }) {
  return <p role="status" className="flex h-56 items-center justify-center text-center text-sm text-slate-500">{children}</p>;
}

/** Clickable legend: toggles a series or slice; the value stays visible beside its label. */
export function Legend({ items, hidden, toggle }: { items: { key: string; label: string; color: string; value?: number }[]; hidden: Set<string>; toggle: (key: string) => void }) {
  return <div className="mt-3 flex flex-wrap gap-2">{items.map(item => (
    <button key={item.key} type="button" aria-pressed={!hidden.has(item.key)} onClick={() => toggle(item.key)}
      className={'inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-700 hover:bg-slate-50 ' + (hidden.has(item.key) ? 'opacity-40 line-through' : '')}>
      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />{item.label}{item.value !== undefined && <strong className="font-semibold">{item.value}</strong>}
    </button>))}</div>;
}

export function useHidden() {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setHidden(current => { const next = new Set(current); next.has(key) ? next.delete(key) : next.add(key); return next; });
  return { hidden, toggle };
}

export function Donut({ slices, colors, onSelect, empty }: { slices: Slice[]; colors: Record<string, string>; onSelect: (slice: Slice) => void; empty: string }) {
  const { hidden, toggle } = useHidden();
  const shown = slices.filter(slice => !hidden.has(slice.key) && slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return <>
    {total === 0 ? <ChartState>{empty}</ChartState> : <div className="relative h-56">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={shown} dataKey="value" nameKey="label" innerRadius="58%" outerRadius="85%" paddingAngle={shown.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}
            onClick={(entry: { payload?: Slice }) => entry?.payload && onSelect(entry.payload)} className="cursor-pointer">
            {shown.map(slice => <Cell key={slice.key} fill={colors[slice.key]} />)}
          </Pie>
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value) => [`${value} (${Math.round(Number(value) / total * 100)}%)`, '']} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-bold text-slate-800">{shown.reduce((sum, s) => sum + s.value, 0)}</span><span className="text-xs text-slate-500">shown</span></div>
    </div>}
    <Legend items={slices.map(slice => ({ key: slice.key, label: slice.label, color: colors[slice.key], value: slice.value }))} hidden={hidden} toggle={toggle} />
  </>;
}

export default function AdminDashboardCharts() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<Period>('day');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [data, setData] = useState<ChartData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const usageSeries = useHidden();

  const load = useCallback(async (signal: { cancelled: boolean }) => {
    setLoading(true); setError('');
    const query = new URLSearchParams({ period });
    if (applied.from) query.set('date_from', applied.from);
    if (applied.to) query.set('date_to', applied.to);
    try {
      const result = await apiRequest<ChartData>(`/api/admin/dashboard/charts?${query}`);
      if (!signal.cancelled) setData(result);
    } catch (err) {
      if (!signal.cancelled) setError(err instanceof Error ? err.message : 'Charts are unavailable.');
    } finally {
      if (!signal.cancelled) setLoading(false);
    }
  }, [period, applied]);
  useEffect(() => { const signal = { cancelled: false }; void load(signal); return () => { signal.cancelled = true; }; }, [load]);

  const range = data?.range;
  const reportLink = (dateFrom: string, dateTo: string, extra = '') => navigate(`/app/reports?category=entry-exit&date_from=${dateFrom}&date_to=${dateTo}${extra}`);
  const usageEmpty = data !== null && data.usage.every(bucket => bucket.total === 0);
  const rangeInvalid = !!from && !!to && from > to;

  return (
    <section aria-label="Dashboard charts" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Period" className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
            className={'min-h-9 rounded-lg px-3 text-sm ' + (period === value ? 'bg-white font-semibold text-[#132A4A] shadow-sm' : 'text-slate-500')}>{label}</button>)}
        </div>
        <label className="text-xs text-slate-500">From<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="ml-2 min-h-9 rounded-lg border border-slate-200 px-2 text-sm text-slate-700" /></label>
        <label className="text-xs text-slate-500">To<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="ml-2 min-h-9 rounded-lg border border-slate-200 px-2 text-sm text-slate-700" /></label>
        <Button size="sm" variant="outline" disabled={rangeInvalid || loading} onClick={() => setApplied({ from, to })}>Apply</Button>
        {(applied.from || applied.to) && <Button size="sm" variant="ghost" onClick={() => { setFrom(''); setTo(''); setApplied({ from: '', to: '' }); }}>Reset</Button>}
        {range && <span className="text-xs text-slate-500">{range.date_from} – {range.date_to}</span>}
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><span>{error}</span><Button size="sm" variant="outline" onClick={() => void load({ cancelled: false })}>Retry</Button></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Parking Usage Trend" sub="Recorded parking sessions · select a bar to open its entry and exit records">
          {!data ? <ChartState>{loading ? 'Loading…' : 'No data.'}</ChartState> : usageEmpty ? <ChartState>No parking sessions in this period.</ChartState> : <div className={'h-56 ' + (loading ? 'opacity-60' : '')}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.usage} barCategoryGap="20%" onClick={(state: { activeTooltipIndex?: number | string | null }) => { const bucket = data.usage[Number(state?.activeTooltipIndex)]; if (bucket) reportLink(bucket.date_from, bucket.date_to); }}>
                <CartesianGrid vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} width={32} />
                <Tooltip cursor={{ fill: 'rgba(37,125,224,0.08)' }} contentStyle={TOOLTIP_STYLE} />
                {!usageSeries.hidden.has('cars') && <Bar dataKey="cars" name="Cars" stackId="usage" fill={VEHICLE_COLOR.car} stroke="#fff" strokeWidth={1} className="cursor-pointer" />}
                {!usageSeries.hidden.has('motorcycles') && <Bar dataKey="motorcycles" name="Motorcycles" stackId="usage" fill={VEHICLE_COLOR.motorcycle} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} className="cursor-pointer" />}
              </BarChart>
            </ResponsiveContainer>
          </div>}
          {data && <Legend items={[{ key: 'cars', label: 'Cars', color: VEHICLE_COLOR.car }, { key: 'motorcycles', label: 'Motorcycles', color: VEHICLE_COLOR.motorcycle }]} hidden={usageSeries.hidden} toggle={usageSeries.toggle} />}
        </ChartCard>

        <ChartCard title="Sessions by Vehicle Type" sub="Same period · select a slice to open its records">
          {!data ? <ChartState>{loading ? 'Loading…' : 'No data.'}</ChartState> : <Donut slices={data.vehicle_types} colors={VEHICLE_COLOR} empty="No parking sessions in this period." onSelect={slice => range && reportLink(range.date_from, range.date_to, `&vehicle_type=${slice.key}`)} />}
        </ChartCard>

        <ChartCard title="Registered Users by Category" sub="Accounts that are not archived · select a bar to open the list">
          {!data ? <ChartState>{loading ? 'Loading…' : 'No data.'}</ChartState> : data.users.every(slice => slice.value === 0) ? <ChartState>No registered users yet.</ChartState> : <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.users} layout="vertical" margin={{ left: 8, right: 24 }} onClick={(state: { activeTooltipIndex?: number | string | null }) => { const slice = data.users[Number(state?.activeTooltipIndex)]; if (slice) navigate(`/app/users?category=${slice.key}`); }}>
                <CartesianGrid horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" tick={AXIS} axisLine={false} tickLine={false} width={150} />
                <Tooltip cursor={{ fill: 'rgba(37,125,224,0.08)' }} contentStyle={TOOLTIP_STYLE} formatter={(value) => [value, 'Accounts']} />
                <Bar dataKey="value" name="Accounts" fill={SERIES[0]} radius={[0, 4, 4, 0]} barSize={18} className="cursor-pointer" label={{ position: 'right', fontSize: 11, fill: '#334155' }} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </ChartCard>

        <ChartCard title="RFID Credential Distribution" sub="Registered stickers by status · select a slice to open RFID Inventory">
          {!data ? <ChartState>{loading ? 'Loading…' : 'No data.'}</ChartState> : <Donut slices={data.rfid} colors={RFID_COLOR} empty="No registered stickers yet." onSelect={slice => navigate(`/app/rfid/inventory?card=${slice.key === 'revoked' ? 'inactive' : slice.key}`)} />}
        </ChartCard>
      </div>
    </section>
  );
}
