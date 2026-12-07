import React, { useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Download, Printer, RefreshCw, SlidersHorizontal, ChevronRight, BarChart3, Table2 } from "lucide-react"
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, Cell } from "recharts"
import { PageHeader, Card, Button, Input, Select, Table, Modal, Badge, navigateTabs } from "../../components/ui"
import { Legend, useHidden, Donut, ChartState, SERIES, TOOLTIP_STYLE, AXIS, type Slice } from "../../components/AdminDashboardCharts"
import { apiRequest, apiBlob } from "../../lib/apiClient"
import { formatCampusDateTime } from "../../lib/datetime"
import {
  REPORT_TYPES, reportType, defaultFilters, reportQuery, filterKeys, reportStatuses, campusDate, daysBefore, searchHint, bucketRange, autoGroupBy,
  type ReportFilters, type ReportType,
} from "../../lib/reportConfig"

type ReportRow = Record<string, unknown>
type Metric = { label: string; value: number | null; unit?: string }
type NameValue = { name: string; value: number }
type Report = {
  data: ReportRow[]
  summary: Metric[]
  charts: {
    daily?: { label: string; cars: number; motorcycles: number; records: number }[]
    status?: NameValue[]
    hourly?: { hour: string; value: number }[]
    heatmap?: { weekday: number; hour: number; value: number }[]
    busiest_hour?: string | null
    least_busy_hour?: string | null
    occupancy?: { label: string; cars: number; motorcycles: number }[]
    user_types?: NameValue[]
    vehicle_types?: NameValue[]
    areas?: NameValue[]
  }
  meta: { title: string; generated_at: string; generated_by: string; date_basis: string; columns: Record<string, string>; notes: string[] }
  pagination: { current_page: number; last_page: number; per_page: number; total: number }
  snapshot: {
    overall: { capacity: number; occupied: number; available: number; maintenance: number; occupancy_percent: number }
    inside: { total: number; consistent: boolean }
    areas: { parking_area_id: number; area_name: string; capacity: number; occupied: number; available: number; occupancy_percent: number }[]
    today_entries: number
    today_exits: number
    today_denied: number
    status: string
    campus_date: string
  }
  areas: { parking_area_id: number; area_name: string; category?: "car" | "motorcycle" }[]
}

/** Analytics: each chart reads one report type's real data; clicking a mark opens the matching report records. */
type ChartKind = "trend" | "hours" | "occupancy" | "breakdown"
type ChartDef = { key: string; label: string; type: string; kind: ChartKind; field?: "status" | "vehicle_types" | "user_types" | "areas" }
export const ANALYTICS_CHARTS: ChartDef[] = [
  { key: "usage", label: "Parking usage over time", type: "transactions", kind: "trend" },
  { key: "entry-exit", label: "Entry and exit trends", type: "entry-exit", kind: "trend" },
  { key: "peak-hours", label: "Peak hours", type: "entry-exit", kind: "hours" },
  { key: "occupancy", label: "Area occupancy", type: "occupancy", kind: "occupancy" },
  { key: "areas", label: "Parking sessions by area", type: "transactions", kind: "breakdown", field: "areas" },
  { key: "vehicle-types", label: "Vehicle types", type: "entry-exit", kind: "breakdown", field: "vehicle_types" },
  { key: "user-types", label: "User types", type: "entry-exit", kind: "breakdown", field: "user_types" },
  { key: "visitors", label: "Visitor volume", type: "visitors", kind: "trend" },
  { key: "rfid-status", label: "RFID access results", type: "rfid-access", kind: "breakdown", field: "status" },
  { key: "violations", label: "Violations by status", type: "violations", kind: "breakdown", field: "status" },
  { key: "releases", label: "Emergency release trends", type: "releases", kind: "trend" },
  { key: "accounts", label: "Account status", type: "users", kind: "breakdown", field: "status" },
]
const FIELD_FILTER = { status: "status", vehicle_types: "vehicle_type", user_types: "user_type", areas: "area_id" } as const
const OTHER_COLOR = "#94a3b8"

function label(value: string) {
  return value.replace(/_/g, " ").replace(/^./, (s) => s.toUpperCase())
}
function display(value: unknown, key: string): string {
  if (value === null || value === undefined || value === "") return "—"
  if (["occurred_at", "entry_at", "exit_at", "released_at"].includes(key)) return formatCampusDateTime(String(value))
  if (typeof value === "object") return JSON.stringify(value, null, 2)
  if (typeof value === "number") return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 }).format(value)
  return String(value)
}
function readFilters(params: URLSearchParams): ReportFilters {
  const filters = defaultFilters()
  for (const key of Object.keys(filters) as Array<keyof ReportFilters>) if (params.has(key)) filters[key] = params.get(key)!
  return filters
}
const BLANK = { vehicle_type: "", user_type: "", status: "", search: "", area_id: "", method: "", direction: "" }

/** Report filters for one report type: only the filters that type supports are shown. */
function FilterForm({ type, draft, setDraft, areas, analytics, loading, dirty, onApply, onRefresh }: {
  type: ReportType; draft: ReportFilters; setDraft: (f: ReportFilters) => void; areas: Report["areas"]; analytics: boolean
  loading: boolean; dirty: boolean; onApply: () => void; onRefresh: () => void
}) {
  const [formError, setFormError] = useState("")
  const supported = filterKeys(type.category, type.dataset)
  const statuses = reportStatuses(type.category, type.dataset)
  const change = (key: keyof ReportFilters, value: string) => setDraft({ ...draft, [key]: value })
  // Each parking area holds one vehicle category, so one "Parking category" filter covers vehicle type and area:
  // it is sent as the vehicle type where the report has one, otherwise as the matching area.
  const categories = [...new Set(areas.map((a) => a.category).filter((c): c is "car" | "motorcycle" => !!c))].sort()
  const category = draft.vehicle_type || areas.find((a) => String(a.parking_area_id) === draft.area_id)?.category || ""
  function chooseCategory(value: string) {
    const byType = supported.includes("vehicle_type")
    const area = areas.find((a) => a.category === value)
    setDraft({ ...draft, vehicle_type: byType ? value : "", area_id: !byType && value && area ? String(area.parking_area_id) : "" })
  }
  function preset(name: string) {
    const today = campusDate()
    const from = { yesterday: daysBefore(today, 1), "7": daysBefore(today, 6), "30": daysBefore(today, 29), year: today.slice(0, 4) + "-01-01" }[name] ?? today
    setDraft({ ...draft, date_from: from, date_to: name === "yesterday" ? from : today })
  }
  function submit(e: React.FormEvent) {
    e.preventDefault()
    const days = (Date.parse(draft.date_to) - Date.parse(draft.date_from)) / 86400000
    if (!Number.isFinite(days) || days < 0 || days > 365) return setFormError("Choose a valid period of 1 to 366 days.")
    setFormError("")
    onApply()
  }
  return (
    <form onSubmit={submit}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[["today", "Today"], ["yesterday", "Yesterday"], ["7", "7 days"], ["30", "30 days"], ["year", "This year"]].map(([key, text]) => (
          <button key={key} type="button" onClick={() => preset(key)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-600 hover:border-[#132A4A]">{text}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Input label="Start date" aria-label="Start date" type="date" required value={draft.date_from} onChange={(e) => change("date_from", e.target.value)} />
        <Input label="End date" aria-label="End date" type="date" required value={draft.date_to} min={draft.date_from} onChange={(e) => change("date_to", e.target.value)} />
        {!analytics && supported.includes("search") && (
          <Input label="Search" aria-label="Search records" placeholder={searchHint(type)} maxLength={100} value={draft.search} onChange={(e) => change("search", e.target.value)} />
        )}
        {(supported.includes("vehicle_type") || supported.includes("area_id")) && (
          <Select label="Parking category" aria-label="Parking category" value={category} onChange={(e) => chooseCategory(e.target.value)}>
            <option value="">All</option>
            {categories.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </Select>
        )}
        {supported.includes("user_type") && (
          <Select label="User type" aria-label="User type" value={draft.user_type} onChange={(e) => change("user_type", e.target.value)}>
            <option value="">All users</option>
            {["student", "faculty", "employee", "security", "admin", "guest", "other"].map((role) => (
              <option key={role} value={role}>{role === "security" ? "Parking staff" : label(role)}</option>
            ))}
          </Select>
        )}
        {supported.includes("status") && statuses.length > 0 && (
          <Select label="Status" aria-label="Record status" value={draft.status} onChange={(e) => change("status", e.target.value)}>
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status === "used" && type.category === "releases" ? "Released" : label(status)}</option>)}
          </Select>
        )}
        {supported.includes("direction") && (
          <Select label="Entry / exit" aria-label="Entry or exit" value={draft.direction} onChange={(e) => change("direction", e.target.value)}>
            <option value="">Entry and exit</option><option value="in">Entry</option><option value="out">Exit</option>
          </Select>
        )}
        {supported.includes("method") && (
          <Select label="Access method" aria-label="Access method" value={draft.method} onChange={(e) => change("method", e.target.value)}>
            <option value="">All methods</option><option value="rfid">RFID</option><option value="qr">Visitor QR</option><option value="manual">Manual override</option>
          </Select>
        )}
        {!analytics && (
          <Select label="Sort" aria-label="Sort records" value={draft.sort} onChange={(e) => change("sort", e.target.value)}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            {statuses.length > 0 && <option value="status">Status</option>}
            {["overview", "entry-exit"].includes(type.category) && <option value="duration">Longest stay</option>}
          </Select>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={loading}><SlidersHorizontal size={15} /> Apply filters</Button>
        <Button variant="outline" disabled={loading} onClick={onRefresh}><RefreshCw size={15} /> Refresh</Button>
        {dirty && <span role="status" className="text-xs text-amber-700">Filters changed. Apply to update{analytics ? "" : " the report and enable export"}.</span>}
      </div>
      {formError && <p role="alert" className="mt-3 text-sm text-red-700">{formError}</p>}
    </form>
  )
}

/** Fixed colour per entity (validated categorical order); more than five entities fold into grey. */
function colorsFor(names: string[], order: string[]): Record<string, string> {
  const known = [...order, ...names.filter((n) => !order.includes(n)).sort()]
  return Object.fromEntries(names.map((n) => [n, known.indexOf(n) < SERIES.length && n !== "unknown" ? SERIES[known.indexOf(n)] : OTHER_COLOR]))
}

function AnalyticsChart({ chart, type, report, groupBy, period, onDrill }: {
  chart: ChartDef; type: ReportType; report: Report; groupBy: string; period: { from: string; to: string }; onDrill: (extra: Partial<ReportFilters>) => void
}) {
  const series = useHidden()
  const c = report.charts
  if (chart.kind === "trend") {
    const vehicleSplit = !["users", "history"].includes(type.category)
    const data = (c.daily ?? []).map((p) => ({ ...p, other: Math.max(0, p.records - p.cars - p.motorcycles) }))
    const keys = vehicleSplit
      ? [{ key: "cars", label: "Cars", color: SERIES[0] }, { key: "motorcycles", label: "Motorcycles", color: SERIES[1] }, { key: "other", label: "No vehicle type", color: OTHER_COLOR }]
      : [{ key: "records", label: "Records", color: SERIES[0] }]
    if (!data.length) return <ChartState>No records in this period.</ChartState>
    return (
      <>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} barCategoryGap="20%" onClick={(state: { activeLabel?: string | number }) => {
              const point = data.find((p) => p.label === String(state?.activeLabel))
              if (point) onDrill(bucketRange(point.label, groupBy, period.from, period.to) ?? {})
            }}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={AXIS} minTickGap={24} />
              <YAxis allowDecimals={false} tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "#f1f5f9" }} />
              {keys.filter((k) => !series.hidden.has(k.key)).map((k) => (
                <Bar key={k.key} dataKey={k.key} name={k.label} stackId="a" fill={k.color} stroke="#fff" strokeWidth={1} className="cursor-pointer" isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legend items={keys.map((k) => ({ ...k, value: data.reduce((sum, p) => sum + Number((p as Record<string, unknown>)[k.key] ?? 0), 0) }))} hidden={series.hidden} toggle={series.toggle} />
        <p className="mt-2 text-xs text-slate-500">Select a bar to open that period's records.</p>
      </>
    )
  }
  if (chart.kind === "hours") {
    const hours = c.hourly ?? []
    const heat = c.heatmap ?? []
    const max = Math.max(1, ...heat.map((p) => Number(p.value)))
    if (!hours.some((h) => h.value > 0)) return <ChartState>No entries in this period.</ChartState>
    return (
      <div className="space-y-5">
        <p className="text-xs text-slate-500">Busiest: <strong>{c.busiest_hour ?? "—"}</strong> · Least busy: <strong>{c.least_busy_hour ?? "—"}</strong> · Manila time</p>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={hours} onClick={() => onDrill({})}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="hour" tick={AXIS} minTickGap={20} />
              <YAxis allowDecimals={false} tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "#f1f5f9" }} />
              <Bar dataKey="value" name="Entries" fill={SERIES[0]} radius={[4, 4, 0, 0]} className="cursor-pointer" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="max-w-full overflow-x-auto pb-2">
          <div className="grid min-w-[650px] gap-1" style={{ gridTemplateColumns: "40px repeat(24, minmax(18px, 1fr))" }}>
            <span />
            {Array.from({ length: 24 }, (_, hour) => <span key={hour} className="text-center text-[10px] text-slate-400">{hour}</span>)}
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, weekday) => (
              <React.Fragment key={day}>
                <span className="self-center text-xs text-slate-500">{day}</span>
                {Array.from({ length: 24 }, (_, hour) => {
                  const value = Number(heat.find((p) => Number(p.weekday) === weekday && Number(p.hour) === hour)?.value ?? 0)
                  return <span key={hour} title={`${day} ${hour}:00 · ${value} entries`} aria-label={`${day} ${hour}:00, ${value} entries`} className="h-6 rounded"
                    style={{ background: value ? `rgba(37,125,224,${0.2 + (value / max) * 0.8})` : "#F1F5F9" }} />
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    )
  }
  if (chart.kind === "occupancy") {
    const data = c.occupancy ?? []
    const keys = [{ key: "cars", label: "Cars", color: SERIES[0] }, { key: "motorcycles", label: "Motorcycles", color: SERIES[1] }]
    return (
      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div>
          {!data.length ? <ChartState>No recorded stays in this period.</ChartState> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} onClick={() => onDrill({})}>
                  <CartesianGrid vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={AXIS} minTickGap={30} />
                  <YAxis allowDecimals={false} tick={AXIS} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  {keys.filter((k) => !series.hidden.has(k.key)).map((k) => <Line key={k.key} dataKey={k.key} name={k.label} stroke={k.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <Legend items={keys} hidden={series.hidden} toggle={series.toggle} />
          <p className="mt-2 text-xs text-slate-500">Average vehicles parked per period. Select the chart to open the occupancy records.</p>
        </div>
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-700">Current areas</h3>
          {report.snapshot.areas.map((a) => (
            <div key={a.parking_area_id}>
              <div className="flex justify-between gap-2 text-sm"><span>{a.area_name}</span><strong>{a.occupied} / {a.capacity}</strong></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.min(a.occupancy_percent, 100)}%`, background: SERIES[0] }} /></div>
              <p className="mt-1 text-xs text-slate-500">{a.available} available · {a.occupancy_percent}%</p>
            </div>
          ))}
        </div>
      </div>
    )
  }
  // Breakdown: a donut (with a clickable legend) for up to five groups, otherwise a ranked bar chart.
  const field = chart.field!
  const rows = (c[field] ?? []).map((r) => ({ name: String(r.name), value: Number(r.value) }))
  const order = field === "status" ? reportStatuses(type.category, type.dataset) : field === "vehicle_types" ? ["car", "motorcycle"] : []
  const colors = colorsFor(rows.map((r) => r.name), order)
  const nameOf = (n: string) => (n === "unknown" ? "Not recorded" : n === "security" ? "Parking staff" : n === "used" && type.category === "releases" ? "Released" : label(n))
  const drill = (name: string) => {
    if (name === "unknown") return onDrill({})
    if (field === "areas") {
      const area = report.areas.find((a) => a.area_name === name)
      return onDrill(area ? { area_id: String(area.parking_area_id) } : {})
    }
    onDrill({ [FIELD_FILTER[field]]: name })
  }
  if (!rows.length) return <ChartState>No records in this period.</ChartState>
  if (rows.length <= SERIES.length) {
    const slices: Slice[] = rows.map((r) => ({ key: r.name, label: nameOf(r.name), value: r.value }))
    return <><Donut slices={slices} colors={colors} empty="No records in this period." onSelect={(s) => drill(s.key)} /><p className="mt-2 text-xs text-slate-500">Select a segment to open its records; select a legend item to hide it.</p></>
  }
  const shown = rows.filter((r) => !series.hidden.has(r.name))
  return (
    <>
      <div style={{ height: Math.max(180, shown.length * 34) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={shown.map((r) => ({ ...r, label: nameOf(r.name) }))} layout="vertical" margin={{ left: 8, right: 24 }}
            onClick={(state: { activeTooltipIndex?: number | string | null }) => { const r = shown[Number(state?.activeTooltipIndex)]; if (r) drill(r.name) }}>
            <CartesianGrid horizontal={false} stroke="#e2e8f0" />
            <XAxis type="number" allowDecimals={false} tick={AXIS} />
            <YAxis type="category" dataKey="label" width={130} tick={AXIS} />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "#f1f5f9" }} />
            <Bar dataKey="value" name="Records" radius={[0, 4, 4, 0]} className="cursor-pointer" isAnimationActive={false}>
              {shown.map((r) => <Cell key={r.name} fill={colors[r.name]} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={rows.map((r) => ({ key: r.name, label: nameOf(r.name), color: colors[r.name], value: r.value }))} hidden={series.hidden} toggle={series.toggle} />
    </>
  )
}

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const view = params.get("view") === "analytics" ? "analytics" : "reports"
  const chart = ANALYTICS_CHARTS.find((c) => c.key === params.get("chart")) ?? ANALYTICS_CHARTS[0]
  const type = view === "analytics" ? reportType(chart.type) : reportType(params.get("category"))
  const applied = readFilters(params)
  const page = Math.max(1, Number(params.get("page")) || 1)
  const queryKey = reportQuery(type, { ...applied, per_page: view === "analytics" ? "10" : applied.per_page }).toString()
  const [draft, setDraft] = useState<ReportFilters>(applied)
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [exportError, setExportError] = useState("")
  const [exporting, setExporting] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [selected, setSelected] = useState<ReportRow | null>(null)
  useEffect(() => {
    setDraft(readFilters(params))
    setSelected(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey])
  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    setError("")
    setExportError("")
    void apiRequest<Report>(`/api/admin/reports?${queryKey}&page=${view === "analytics" ? 1 : page}`, { signal: abort.signal })
      .then((data) => {
        if (!Array.isArray(data.data) || !data.meta?.columns || !data.snapshot) throw new Error("Unexpected report response. Please update both frontend and backend.")
        if (!abort.signal.aborted) setReport(data)
      })
      .catch((e) => { if (!abort.signal.aborted) { setReport(null); setError(e instanceof Error ? e.message : "Unable to load report.") } })
      .finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [queryKey, page, view, refresh])

  const dirty = reportQuery(type, draft).toString() !== reportQuery(type, applied).toString()
  /** Writes the URL: view, report/chart and only the filters that apply. */
  function go(next: { view?: string; category?: string; chart?: string; filters?: ReportFilters; page?: number }) {
    const v = next.view ?? view
    const t = reportType(v === "analytics" ? (ANALYTICS_CHARTS.find((c) => c.key === (next.chart ?? chart.key)) ?? chart).type : next.category ?? type.key)
    const q = reportQuery(t, next.filters ?? applied)
    q.delete("category")
    q.delete("dataset")
    const out = new URLSearchParams({ view: v })
    if (v === "analytics") out.set("chart", next.chart ?? chart.key)
    else out.set("category", t.key)
    q.forEach((value, key) => out.set(key, value))
    if (next.page && next.page > 1) out.set("page", String(next.page))
    setParams(out)
  }
  const keepDates = (): ReportFilters => ({ ...applied, ...BLANK })
  function drill(extra: Partial<ReportFilters>) {
    go({ view: "reports", category: type.key, filters: { ...applied, ...extra } })
  }

  async function download(format: "csv" | "excel" | "print") {
    if (!report || dirty || loading || exporting) return
    setExporting(format)
    setExportError("")
    // Open synchronously during the user's click so browsers allow the print window.
    const printWindow = format === "print" ? window.open("", "_blank") : null
    if (printWindow) {
      printWindow.opener = null
      printWindow.document.title = "Preparing PASS report"
      printWindow.document.body.textContent = "Preparing all matching records…"
    }
    try {
      const blob = await apiBlob(`/api/admin/reports/export?${queryKey}&format=${format}`)
      if (format === "print") {
        if (!printWindow) throw new Error("Allow pop-ups for PASS to open the print / PDF report.")
        // The server renders and escapes every cell.
        const html = await blob.text()
        printWindow.document.open()
        printWindow.document.write(html)
        printWindow.document.close()
        printWindow.focus()
        printWindow.print()
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `PASS-${type.key}-${applied.date_from}-to-${applied.date_to}.${format === "excel" ? "xml" : "csv"}`
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      }
    } catch (e) {
      printWindow?.close()
      setExportError(e instanceof Error ? e.message : "Export failed. Please try again.")
    } finally {
      setExporting("")
    }
  }

  const canExport = view === "reports" && !loading && !!report?.pagination.total && !dirty && !exporting
  const groups = [...new Set(REPORT_TYPES.map((t) => t.group))]
  const tableColumns = report
    ? Object.entries(report.meta.columns)
        .filter(([key]) => !["details", "old_values", "new_values", "user_type", "user_code"].includes(key))
        .slice(0, 7)
        .map(([key, text]) => ({
          key,
          label: text,
          render: (row: ReportRow) =>
            key === "status" ? (
              <Badge variant={["denied", "rejected", "integrity_warning", "revoked"].includes(String(row[key])) ? "danger" : ["pending", "active", "open"].includes(String(row[key])) ? "warning" : "default"}>
                {type.category === "releases" && row[key] === "used" ? "Released" : label(String(row[key] ?? "—"))}
              </Badge>
            ) : (
              <span className={key === "plate_number" ? "font-mono font-semibold text-[#132A4A]" : "break-words"}>{display(row[key], key)}</span>
            ),
        }))
    : []

  return (
    <div className="min-w-0 space-y-5 animate-fadein">
      <PageHeader
        title="Reports and Analytics"
        subtitle="All dates and times use Manila time"
        action={view === "reports" && (
          <div className="flex flex-wrap gap-2" aria-label="Export this report">
            <Button size="sm" variant="outline" disabled={!canExport} onClick={() => download("csv")}><Download size={15} /> CSV</Button>
            <Button size="sm" variant="outline" disabled={!canExport} onClick={() => download("excel")}><Download size={15} /> Excel</Button>
            <Button size="sm" disabled={!canExport} onClick={() => download("print")}><Printer size={15} /> Print / PDF</Button>
          </div>
        )}
      />
      <div role="tablist" aria-label="Reports and Analytics views" onKeyDown={navigateTabs} className="pass-tabs flex gap-1 rounded-xl bg-slate-100 p-1 w-fit">
        {([["reports", "Reports", <Table2 key="r" size={15} />], ["analytics", "Analytics", <BarChart3 key="a" size={15} />]] as const).map(([key, text, icon]) => (
          <button key={key} type="button" role="tab" tabIndex={view === key ? 0 : -1} aria-selected={view === key} onClick={() => go({ view: key, filters: keepDates() })}
            className={"inline-flex min-h-9 items-center gap-2 rounded-lg px-4 text-sm " + (view === key ? "bg-white font-semibold text-[#132A4A] shadow-sm" : "text-slate-500")}>
            {icon}{text}
          </button>
        ))}
      </div>

      <Card className="p-4 sm:p-5 space-y-4">
        {view === "reports" ? (
          <Select label="Report" aria-label="Report" value={type.key} onChange={(e) => go({ category: e.target.value, filters: keepDates() })}>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {REPORT_TYPES.filter((t) => t.group === g).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </optgroup>
            ))}
          </Select>
        ) : (
          <Select label="Chart" aria-label="Chart" value={chart.key} onChange={(e) => go({ chart: e.target.value, filters: keepDates() })}>
            {ANALYTICS_CHARTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </Select>
        )}
        <FilterForm type={type} draft={draft} setDraft={setDraft} areas={report?.areas ?? []} analytics={view === "analytics"} loading={loading} dirty={dirty}
          onApply={() => { go({ filters: draft }); setRefresh((v) => v + 1) }} onRefresh={() => setRefresh((v) => v + 1)} />
      </Card>

      {(error || exportError) && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error || exportError}
          {error && <div className="mt-3"><Button variant="outline" size="sm" onClick={() => setRefresh((v) => v + 1)}>Try again</Button></div>}
        </div>
      )}
      {loading && !report && (
        <Card className="p-10 text-center">
          <RefreshCw size={22} className="mx-auto animate-spin text-[#132A4A]" />
          <p role="status" className="mt-3 text-sm text-slate-500">Loading matching PASS records…</p>
        </Card>
      )}

      {report && view === "analytics" && (
        <div className={"space-y-5 " + (loading ? "opacity-60" : "")} aria-busy={loading}>
          <Card className="min-w-0 p-4 sm:p-6">
            <h2 className="font-semibold text-slate-700">{chart.label}</h2>
            <p className="mb-4 text-xs text-slate-400">{type.label} · {applied.date_from} to {applied.date_to} · {report.pagination.total} records</p>
            <AnalyticsChart key={chart.key + queryKey} chart={chart} type={type} report={report} groupBy={autoGroupBy(applied.date_from, applied.date_to)} period={{ from: applied.date_from, to: applied.date_to }} onDrill={drill} />
          </Card>
        </div>
      )}

      {report && view === "reports" && (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
              <div>
                <h2 className="font-semibold text-[#132A4A]">{type.label}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {report.pagination.total} matching records · {applied.date_from} to {applied.date_to} · exports include every matching page
                </p>
              </div>
              <Select aria-label="Rows per page" value={applied.per_page} onChange={(e) => go({ filters: { ...applied, per_page: e.target.value } })} className="w-auto">
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}
              </Select>
            </div>
            {loading ? (
              <p role="status" className="p-10 text-center text-sm text-slate-500">Loading…</p>
            ) : report.data.length ? (
              <Table
                columns={[...tableColumns, { key: "view", label: "Details", render: (row: ReportRow) => <Button size="sm" variant="outline" onClick={() => setSelected(row)}>View <ChevronRight size={14} /></Button> }]}
                data={report.data}
                onRowClick={setSelected}
              />
            ) : (
              <p className="p-10 text-center text-sm text-slate-500">No matching records for these filters.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-4">
              <span className="text-xs text-slate-500">Page {report.pagination.current_page} of {report.pagination.last_page}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => go({ page: page - 1 })}>Previous</Button>
                <Button size="sm" variant="outline" disabled={page >= report.pagination.last_page || loading} onClick={() => go({ page: page + 1 })}>Next</Button>
              </div>
            </div>
          </Card>
          <details className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
            <summary className="cursor-pointer font-semibold text-slate-600">About this report</summary>
            <ul className="mt-3 list-disc space-y-2 pl-4 leading-relaxed">
              <li>{report.meta.date_basis}</li>
              {report.meta.notes.map((note) => <li key={note}>{note}</li>)}
              <li>Exports contain only this report with its applied filters (CSV and Excel up to 50,000 rows). They are not database backups; backups are in Settings.</li>
            </ul>
          </details>
        </>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} title="Record details" size="lg">
        {selected && (
          <dl className="space-y-3">
            {Object.entries(report?.meta.columns ?? {}).map(([key, text]) => (
              <div key={key} className="border-b border-slate-100 pb-3">
                <dt className="mb-1 text-xs text-slate-400">{text}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm text-slate-700">{display(selected[key], key)}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  )
}
