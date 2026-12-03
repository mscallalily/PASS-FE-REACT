import DocumentAssistancePanel, { type AssistanceReport } from "./DocumentAssistancePanel"
import React, { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "../context/AuthContext"
import { apiBlob, apiRequest, getToken } from "../lib/apiClient"
import { useTopicVersion } from "../lib/liveSync"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import RegistrationVehicleForm from "./RegistrationVehicleForm"

export type Application = {
  id: number
  reference: string
  revision: number
  status: string
  corrections: Record<string, string>
  reviewed_sections: string[]
  renewal_sections?: string[]
  decision_reason: string | null
  parking_eligible: boolean
  parking_blockers: string[]
  findings: string[]
  document_assistance?: AssistanceReport
  identity: {
    name: string
    first_name: string
    last_name: string
    email: string
    user_code: string
    department: string
    middle_name?: string
    suffix?: string
    contact_number?: string
  }
  license: {
    number: string
    birth_date: string
    expiry_date: string
    status: string
  }
  vehicle: any
  documents: { kind: string; path: string }[]
}
const SECTION_LABELS: Record<string, string> = {
  identity: "Institutional identity",
  license: "Driver’s license",
  vehicle: "Vehicle and OR/CR",
}
function Document({
  path,
  kind,
  onSeen,
}: {
  path: string
  kind: string
  onSeen: () => void
}) {
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const [url, setUrl] = useState(""),
    [error, setError] = useState("")
  useEffect(() => {
    let current = true,
      objectUrl = ""
    setUrl("")
    setError("")
    apiBlob("/api" + path)
      .then((blob) => {
        if (!current) return
        if (!blob.type.startsWith("image/"))
          throw new Error(
            "Use authorized document review for this file format.",
          )
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
    return () => {
      current = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase">{kind}</p>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt={`${kind} original evidence`}
            className="max-h-72 w-full rounded-lg border object-contain"
            onLoad={() => {
              if (alive.current) onSeen()
            }}
          />
        </a>
      ) : (
        <p className="text-xs">{error || "Loading private document…"}</p>
      )}
    </div>
  )
}

function Correction({
  application,
  section,
  saved,
  close,
}: {
  application: Application
  section: string
  saved: () => void
  close: () => void
}) {
  const [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const [fields, setFields] = useState<Record<string, string>>(
    section === "license"
      ? {
          license_number: application.license.number ?? "",
          birth_date: application.license.birth_date ?? "",
          expiry_date: application.license.expiry_date ?? "",
        }
      : {
          first_name: application.identity.first_name,
          last_name: application.identity.last_name,
          middle_name: application.identity.middle_name ?? "",
          suffix: application.identity.suffix ?? "",
          user_code: application.identity.user_code,
          department: application.identity.department ?? "",
          contact_number: application.identity.contact_number ?? "",
        },
  )
  const correctionLock = useRef(false),
    alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  if (section === "vehicle")
    return (
      <div className="rounded-xl border p-4">
        <RegistrationVehicleForm
          initial={application.vehicle}
          retainCr={application.status === "approved" || !!application.renewal_sections?.includes("vehicle")}
          revision={application.revision}
          onSaved={saved}
        />
        <button onClick={close} className="mt-3 text-sm text-blue-700">
          Cancel
        </button>
      </div>
    )
  const submit = async () => {
    if (!file || busy || correctionLock.current) return
    correctionLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("section", section)
      body.append("revision", String(application.revision))
      Object.entries(fields).forEach(([k, v]) => body.append(k, v))
      body.append(
        section === "license" ? "license_file" : "school_id_file",
        file,
      )
      await apiRequest("/api/registration/application/correct", {
        method: "POST",
        body,
      })
      if (alive.current) saved()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit correction.")
    } finally {
      correctionLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <div className="space-y-3 rounded-xl border p-4">
      <h4 className="font-semibold">
        {SECTION_LABELS[section]} correction / renewal
      </h4>
      {Object.entries(fields).map(([key, value]) => (
        <label key={key} className="block text-sm">
          {key.replace(/_/g, " ")}
          <input
            className="mt-1 w-full rounded-lg border p-3"
            value={value}
            type={key.endsWith("date") ? "date" : "text"}
            disabled={busy}
            onChange={(e) =>
              setFields((p) => ({ ...p, [key]: e.target.value }))
            }
          />
        </label>
      ))}
      <FileUpload
        label="Replacement original document"
        file={file}
        onChange={setFile}
        onError={setError}
        accept={IMAGE_ACCEPT}
        preview
        capture
        disabled={busy}
      />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        disabled={busy || !file}
        onClick={() => void submit()}
        className="rounded-lg bg-blue-800 p-3 text-white disabled:opacity-50"
      >
        Submit this section only
      </button>
      <button disabled={busy} onClick={close} className="ml-3 text-sm">
        Cancel
      </button>
    </div>
  )
}

export default function RegistrationWorkspace() {
  const { user } = useAuth(),
    admin = user?.role === "admin",
    enabled =
      !!user &&
      (admin || ["student", "faculty", "employee"].includes(user.role ?? ""))
  const version = useTopicVersion(["registration"])
  const [rows, setRows] = useState<Application[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<Application | null>(null),
    [editing, setEditing] = useState(""),
    [page, setPage] = useState(1),
    [lastPage, setLastPage] = useState(1),
    [filter, setFilter] = useState("under_review")
  const [showAccepted, setShowAccepted] = useState(false)
  const [seen, setSeen] = useState<string[]>([]),
    [confirmed, setConfirmed] = useState<string[]>([]),
    [tasks, setTasks] = useState<Record<string, string>>({}),
    [reason, setReason] = useState("")
  const request = useRef<AbortController | null>(null),
    scope = `${user?.id}|${getToken()}`,
    latest = useRef(scope)
  latest.current = scope
  const [loadedScope, setLoadedScope] = useState(scope)
  const load = useCallback(async () => {
    request.current?.abort()
    if (!enabled) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError("")
    try {
      const result = await apiRequest<{
        data: Application[] | Application | null
        last_page?: number
      }>(
        admin
          ? `/api/registration/applications?status=${filter}&page=${page}`
          : "/api/registration/application",
        { signal: controller.signal },
      )
      if (controller.signal.aborted || latest.current !== scope) return
      setRows(
        Array.isArray(result.data)
          ? result.data
          : result.data
            ? [result.data]
            : [],
      )
      setLastPage(result.last_page ?? 1)
      setLoadedScope(scope)
    } catch (e) {
      if (!controller.signal.aborted && latest.current === scope) {
        setRows([])
        setLoadedScope(scope)
        setError(
          e instanceof Error ? e.message : "Could not load registration.",
        )
      }
    } finally {
      if (!controller.signal.aborted && latest.current === scope)
        setLoading(false)
    }
  }, [enabled, admin, filter, page, scope])
  useEffect(() => {
    setRows([])
    setSelected(null)
    setEditing("")
    void load()
    return () => request.current?.abort()
  }, [load])
  useEffect(() => {
    if (version && !selected && !editing && !busy) void load()
  }, [version])
  useEffect(() => {
    if (!enabled) return
    const refresh = () => {
      if (
        document.visibilityState === "visible" &&
        !selected &&
        !editing &&
        !busy
      )
        void load()
    }
    const timer = setInterval(refresh, 15000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [enabled, load, selected, editing, busy])
  const open = (a: Application) => {
    setSelected(a)
    setShowAccepted(false)
    setSeen([])
    setConfirmed([])
    setTasks({})
    setReason("")
    setError("")
  }
  const [renewalSections, setRenewalSections] = useState<string[]>([])
  const renewalLock = useRef(false)
  const decisionLock = useRef(false)
  const toggleRenewal = (section: string) => setRenewalSections(p => p.includes(section) ? p.filter(s => s !== section) : [...p, section])
  const startRenewal = async () => {
    if (!rows[0] || busy || renewalLock.current || !renewalSections.length) return
    renewalLock.current = true
    setBusy(true)
    setError("")
    const currentScope = scope
    try {
      await apiRequest("/api/registration/application/start-renewal", {method: "POST", body: {revision: rows[0].revision, sections: renewalSections}})
      if (latest.current !== currentScope) return
      setRenewalSections([])
      await load()
    } catch (e) {
      if (latest.current === currentScope) setError(e instanceof Error ? e.message : "Could not start renewal.")
    } finally {
      renewalLock.current = false
      if (latest.current === currentScope) setBusy(false)
    }
  }
  const decide = async (decision: string) => {
    if (!selected || busy || decisionLock.current) return
    decisionLock.current = true
    setBusy(true)
    setError("")
    const currentScope = scope
    try {
      await apiRequest(`/api/registration/applications/${selected.id}/review`, {
        method: "POST",
        body: {
          revision: selected.revision,
          decision,
          reason,
          confirmed_sections: confirmed,
          ...(decision === "return" ? { corrections: tasks } : {}),
        },
      })
      if (latest.current !== currentScope) return
      setSelected(null)
      await load()
    } catch (e) {
      if (latest.current === currentScope)
        setError(e instanceof Error ? e.message : "Could not save review.")
    } finally {
      decisionLock.current = false
      if (latest.current === currentScope) setBusy(false)
    }
  }
  if (!enabled || (!admin && !loading && !error && !rows.length)) return null
  if (loadedScope !== scope)
    return <p className="text-sm">Loading registration…</p>
  const own = rows[0]
  return (
    <section className="mb-5 space-y-4 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-blue-950">
            {admin
              ? "Consolidated registration review"
              : "My registration and renewals"}
          </h2>
          <p className="text-sm text-slate-500">
            One application · specific corrections · shared web and mobile
            status
          </p>
        </div>
        <button
          disabled={loading || busy || !!editing}
          onClick={() => void load()}
          className="rounded-lg border px-3 py-2 text-sm"
        >
          Refresh
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {loading && !rows.length && (
        <p className="text-sm">Loading registration…</p>
      )}
      {admin && (
        <>
          <label className="text-sm">
            Queue{" "}
            <select
              value={filter}
              onChange={(e) => {
                setPage(1)
                setFilter(e.target.value)
              }}
              className="rounded-lg border p-2"
            >
              {[
                "under_review",
                "correction_required",
                "approved",
                "rejected",
              ].map((status) => (
                <option key={status} value={status}>
                  {status.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          {!loading && !rows.length && (
            <p className="text-sm text-slate-500">
              No applications in this queue.
            </p>
          )}
          {rows.map((a) => (
            <button
              key={a.id}
              onClick={() => open(a)}
              className="flex w-full flex-wrap justify-between gap-2 rounded-xl border p-4 text-left"
            >
              <span>
                <strong>{a.reference}</strong> · {a.identity.name}
                <br />
                <span className="text-xs text-slate-500">
                  {a.vehicle.plate_number} · {a.identity.email}
                </span>
              </span>
              <span className="text-sm">{a.status.replace(/_/g, " ")}</span>
            </button>
          ))}
          <div className="flex items-center gap-4 text-sm">
            <button
              disabled={page === 1 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {lastPage}
            </span>
            <button
              disabled={page >= lastPage || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
      {!admin && own && (
        <>
          <p>
            <strong>{own.reference}</strong> · {own.status.replace(/_/g, " ")}
          </p>
          <p className="text-sm">
            {own.vehicle.plate_number} · License valid until{" "}
            {own.license.expiry_date} · Vehicle registration valid until{" "}
            {own.vehicle.registration_valid_until}
          </p>
          <DocumentAssistancePanel key={own.id + "|" + own.revision} report={own.document_assistance} />
          {own.parking_blockers.map((b, i) => (
            <p className="text-sm text-amber-800" key={i}>
              {b}
            </p>
          ))}
          {own.parking_eligible && (
            <p className="text-sm text-green-700">
              Documents and authorization are eligible. Your issued RFID and
              selected vehicle are ready for the usual gate checks.
            </p>
          )}
          {own.decision_reason && (
            <p className="text-sm">Reviewer: {own.decision_reason}</p>
          )}
          {Object.entries(own.corrections).map(([section, note]) => (
            <div key={section} className="rounded-lg bg-amber-50 p-3 text-sm">
              <strong>{SECTION_LABELS[section]}</strong>: {note}
              <button
                onClick={() => setEditing(section)}
                className="ml-3 font-semibold text-blue-800"
              >
                Correct this section
              </button>
            </div>
          ))}
          {own.status === "approved" && (
            <div className="space-y-3">
              <p className="text-sm">Select all documents to renew together. Starting renewal pauses entry until approval.</p>
              <div className="flex flex-wrap gap-3">{[["license", "License"], ["vehicle", "OR/CR"]].map(([section, label]) => <button key={section} disabled={busy} aria-pressed={renewalSections.includes(section)} onClick={() => toggleRenewal(section)} className="rounded-lg border p-3 text-sm">{renewalSections.includes(section) ? "Included" : "Include"}: {label}</button>)}
              <button disabled={busy || !renewalSections.length} onClick={() => void startRenewal()} className="rounded-lg bg-blue-900 p-3 text-sm text-white disabled:opacity-50">Start renewal package</button></div>
            </div>
          )}
          {editing && (
            <Correction
              key={own.revision + "|" + editing}
              application={own}
              section={editing}
              saved={() => {
                setEditing("")
                void load()
              }}
              close={() => setEditing("")}
            />
          )}
        </>
      )}
      {selected && admin && (
        <div className="space-y-4 rounded-xl border-2 border-blue-200 p-4">
          <button
            disabled={busy}
            onClick={() => setSelected(null)}
            className="text-sm text-blue-700"
          >
            Close application
          </button>
          <h3 className="font-bold">
            {selected.reference} · {selected.identity.name}
          </h3>
          <p className="text-sm">
            {selected.identity.user_code} · {selected.identity.department}
            <br />
            {selected.license.number} · Birth date {selected.license.birth_date}{" "}
            · License expiry {selected.license.expiry_date}
            <br />
            {selected.vehicle.plate_number} · {selected.vehicle.make}{" "}
            {selected.vehicle.model} · {selected.vehicle.color}
            <br />
            Registration {selected.vehicle.registration_valid_from} –{" "}
            {selected.vehicle.registration_valid_until}
            <br />
            Ownership: {selected.vehicle.ownership_relationship} ·{" "}
            {selected.vehicle.ownership_explanation}
          </p>
          {!!selected.reviewed_sections.length && (
            <button
              className="text-sm text-blue-700"
              onClick={() => setShowAccepted((v) => !v)}
            >
              {showAccepted
                ? "Hide accepted evidence"
                : "View previously accepted evidence"}
            </button>
          )}
          <DocumentAssistancePanel key={selected.id + "|" + selected.revision} report={selected.document_assistance} />
          {(!selected.document_assistance ? selected.findings : selected.findings.filter(f => f.startsWith("Confirm authorized"))).map((f, i) => (
            <p key={i} className="text-sm text-amber-800">
              {f}
            </p>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            {selected.documents
              .filter(
                (d) =>
                  showAccepted ||
                  !selected.reviewed_sections.includes(
                    ["or", "cr"].includes(d.kind) ? "vehicle" : d.kind,
                  ),
              )
              .map((d) => (
                <Document
                  key={selected.id + "|" + selected.revision + "|" + d.kind}
                  path={d.path}
                  kind={d.kind}
                  onSeen={() =>
                    setSeen((p) => (p.includes(d.kind) ? p : [...p, d.kind]))
                  }
                />
              ))}
          </div>
          {Object.entries(SECTION_LABELS).map(([section, label]) => {
            const accepted = selected.reviewed_sections.includes(section),
              ready = (section === "vehicle" ? ["or", "cr"] : [section]).every(
                (k) => seen.includes(k),
              )
            return (
              <div key={section} className="space-y-2 rounded-lg border p-3">
                <label className="text-sm">
                  <input
                    type="checkbox"
                    disabled={accepted || !ready || busy}
                    checked={accepted || confirmed.includes(section)}
                    onChange={(e) =>
                      setConfirmed((p) =>
                        e.target.checked
                          ? [...p, section]
                          : p.filter((s) => s !== section),
                      )
                    }
                  />{" "}
                  {label}
                  {accepted ? " · previously accepted" : ""}
                </label>
                <label className="block text-xs">
                  Correction required (leave blank when accepted)
                  <input
                    disabled={busy}
                    value={tasks[section] ?? ""}
                    onChange={(e) =>
                      setTasks((p) => {
                        const next = { ...p }
                        if (e.target.value.trim())
                          next[section] = e.target.value
                        else delete next[section]
                        return next
                      })
                    }
                    className="mt-1 w-full rounded-lg border p-2"
                  />
                </label>
              </div>
            )
          })}
          <label className="block text-sm">
            Decision reason
            <textarea
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-lg border p-3"
            />
          </label>
          {selected.status === "under_review" && (
            <div className="flex flex-wrap gap-3">
              <button
                disabled={
                  busy ||
                  !reason.trim() ||
                  Object.keys(tasks).length > 0 ||
                  Object.keys(SECTION_LABELS).some(
                    (s) =>
                      !confirmed.includes(s) &&
                      !selected.reviewed_sections.includes(s),
                  )
                }
                onClick={() => void decide("approve")}
                className="rounded-lg bg-blue-800 p-3 text-white disabled:opacity-50"
              >
                Approve complete application
              </button>
              <button
                disabled={busy || !reason.trim() || !Object.keys(tasks).length}
                onClick={() => void decide("return")}
                className="rounded-lg border p-3 disabled:opacity-50"
              >
                Return selected sections
              </button>
              <button
                disabled={busy || !reason.trim()}
                onClick={() => {
                  if (
                    window.confirm(
                      "Reject this application? The reason will be sent to its owner.",
                    )
                  )
                    void decide("reject")
                }}
                className="rounded-lg border p-3 text-red-700 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
