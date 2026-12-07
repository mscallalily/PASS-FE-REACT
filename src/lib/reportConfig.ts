/**
 * Reports and Analytics (Phase 2): one page, one report-type selector. Each report type maps to a server
 * report category (and dataset, where a category has several tables). Filter and status lists mirror
 * App\Services\Reports\ReportDataset so only applicable filters are shown.
 */
export type ReportType = { key: string; label: string; group: string; category: string; dataset?: string }
export const REPORT_TYPES: ReportType[] = [
  { key: "transactions", label: "Parking transactions", group: "Parking", category: "overview" },
  { key: "entry-exit", label: "Vehicle entry and exit", group: "Parking", category: "entry-exit" },
  { key: "occupancy", label: "Parking occupancy", group: "Parking", category: "occupancy" },
  { key: "violations", label: "Parking violations", group: "Parking", category: "violations" },
  { key: "security", label: "Security and incidents", group: "Parking", category: "security" },
  { key: "users", label: "Registered users", group: "People and vehicles", category: "users" },
  { key: "vehicles", label: "Registered vehicles", group: "People and vehicles", category: "vehicles" },
  { key: "visitors", label: "Visitor records", group: "People and vehicles", category: "visitors" },
  { key: "releases", label: "Emergency vehicle releases", group: "People and vehicles", category: "releases" },
  { key: "rfid-access", label: "RFID access records", group: "RFID", category: "rfid", dataset: "scans" },
  { key: "rfid-assignments", label: "RFID assignment and inventory history", group: "RFID", category: "rfid", dataset: "assignments" },
  { key: "rfid-devices", label: "RFID readers and gates", group: "RFID", category: "rfid", dataset: "devices" },
  { key: "archived-users", label: "Archived accounts", group: "Archive and history", category: "archived", dataset: "users" },
  { key: "archived-vehicles", label: "Archived vehicles", group: "Archive and history", category: "archived", dataset: "vehicles" },
  { key: "history", label: "Record change history", group: "Archive and history", category: "history" },
]
export function reportType(key: string | null | undefined): ReportType {
  return REPORT_TYPES.find((type) => type.key === key) ?? REPORT_TYPES[0]
}
/** Old /app/reports/:category links. Audit moved to Audit Logs (null). */
export function legacyReportType(category: string | undefined): string | null {
  if (category === "audit") return null
  if (category === "overview") return "transactions"
  if (category === "rfid") return "rfid-access"
  return REPORT_TYPES.some((type) => type.key === category) ? category! : "transactions"
}
/** What the search box matches, per report type. */
export function searchHint(type: ReportType): string {
  switch (type.key) {
    case "users":
    case "archived-users":
      return "Name, ID number or email"
    case "rfid-access":
    case "rfid-assignments":
      return "RFID UID, plate, name or ID number"
    case "rfid-devices":
      return "Reader or gate"
    case "releases":
      return "Plate, owner, driver or staff"
    case "history":
      return "Record type, record number or staff"
    default:
      return "Plate, name, ID number or record"
  }
}

export type ReportFilters = {
  date_from: string
  date_to: string
  vehicle_type: string
  user_type: string
  status: string
  search: string
  area_id: string
  method: string
  direction: string
  sort: string
  per_page: string
}
export function filterKeys(category: string, dataset = ""): string[] {
  if (["users", "audit"].includes(category)) return ["search", "user_type", "status"]
  if (category === "rfid")
    return dataset === "devices"
      ? ["search", "status", "area_id"]
      : dataset === "assignments"
        ? ["search", "vehicle_type", "user_type", "status"]
        : ["search", "vehicle_type", "user_type", "status", "direction"]
  if (["releases", "history"].includes(category)) return ["search", "status"]
  if (category === "violations") return ["search", "vehicle_type", "user_type", "status", "area_id"]
  if (category === "archived") return dataset === "vehicles" ? ["search", "vehicle_type"] : ["search", "user_type"]
  if (["vehicles", "visitors"].includes(category)) return ["search", "vehicle_type", "user_type", "status"]
  return ["search", "vehicle_type", "user_type", "status", "area_id", "method"]
}
export function reportStatuses(category: string, dataset = ""): string[] {
  if (category === "users") return ["pending", "active", "suspended", "deactivated"]
  if (category === "vehicles") return ["pending", "approved", "rejected", "suspended", "revoked", "expired", "not_submitted"]
  if (category === "visitors") return ["pending", "approved", "rejected", "cancelled", "expired", "used", "revoked"]
  if (category === "rfid")
    return dataset === "devices"
      ? ["online", "offline", "maintenance"]
      : dataset === "assignments"
        ? ["active", "expired", "revoked", "replaced"]
        : ["granted", "denied"]
  if (category === "security")
    return ["denied", "manual_override", "open", "under_review", "resolved", "dismissed", "escalated", "integrity_warning"]
  if (category === "releases") return ["pending", "used", "rejected", "cancelled", "expired", "session_ended"]
  if (category === "violations") return ["open", "under_review", "resolved", "dismissed", "escalated"]
  if (category === "history") return ["baseline", "created", "updated", "archived", "restored", "deleted"]
  if (category === "audit") return ["recorded"]
  if (category === "archived") return []
  return ["active", "completed", "force_closed", "cancelled"]
}
export function campusDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}
/** Campus date `days` before `from` (YYYY-MM-DD). */
export function daysBefore(from: string, days: number): string {
  return campusDate(new Date(new Date(from + "T00:00:00+08:00").getTime() - days * 86400000))
}
export function defaultFilters(): ReportFilters {
  return {
    date_from: campusDate(), date_to: campusDate(), vehicle_type: "", user_type: "", status: "", search: "",
    area_id: "", method: "", direction: "", sort: "newest", per_page: "25",
  }
}
/** The server query for one report type: only that type's applicable filters are sent. */
export function reportQuery(type: ReportType, filters: ReportFilters): URLSearchParams {
  const allowed = [...filterKeys(type.category, type.dataset), "date_from", "date_to", "sort", "per_page"]
  const params = new URLSearchParams({ category: type.category })
  if (type.dataset) params.set("dataset", type.dataset)
  for (const [key, value] of Object.entries(filters)) if (value && allowed.includes(key)) params.set(key, value)
  return params
}
/** Charts group automatically by period length (same rule as the server): days up to a month, weeks up to four months, then months. */
export function autoGroupBy(from: string, to: string): "day" | "week" | "month" {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1
  return days <= 31 ? "day" : days <= 120 ? "week" : "month"
}
/** Date range of one chart bucket label (day "2026-11-03", week "2026-W45", month "2026-11", year "2026"), clipped to the period. */
export function bucketRange(label: string, groupBy: string, from: string, to: string): { date_from: string; date_to: string } | null {
  const clip = (a: string, b: string) => ({ date_from: a < from ? from : a, date_to: b > to ? to : b })
  if (groupBy === "day" && /^\d{4}-\d{2}-\d{2}$/.test(label)) return clip(label, label)
  if (groupBy === "month" && /^\d{4}-\d{2}$/.test(label)) {
    const [y, m] = label.split("-").map(Number)
    return clip(`${label}-01`, `${label}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`)
  }
  if (groupBy === "year" && /^\d{4}$/.test(label)) return clip(`${label}-01-01`, `${label}-12-31`)
  const week = /^(\d{4})-W(\d{2})$/.exec(label)
  if (groupBy === "week" && week) {
    // ISO week (MySQL %x-W%v): Monday of week 1 is the Monday of the week containing Jan 4.
    const jan4 = new Date(Date.UTC(Number(week[1]), 0, 4))
    const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000 + (Number(week[2]) - 1) * 7 * 86400000)
    const iso = (d: Date) => d.toISOString().slice(0, 10)
    return clip(iso(monday), iso(new Date(monday.getTime() + 6 * 86400000)))
  }
  return null
}
/** Old Records & History links (record_type + record_id, or revision_id) open the Record change history report for that record. */
export function recordHistoryReport(params: URLSearchParams, today = campusDate()): string {
  const type = params.get("record_type"), id = params.get("record_id")
  const search = params.get("revision_id") || (type && id ? `${type} #${id}` : "")
  const query = new URLSearchParams({ view: "reports", category: "history", date_from: daysBefore(today, 365), date_to: today })
  if (search) query.set("search", search)
  return `/app/reports?${query}`
}
