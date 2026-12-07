import React from "react"

export type AssistanceReport = {
  version: string
  advisory_only: boolean
  attention_count?: number
  documents: {
    kind: string
    label: string
    reading_status: string
    issues: { code: string; message: string; field?: string }[]
    comparisons: { field: string; label: string; read: string | null; submitted: string | null; status: string }[]
  }[]
}
const STATUS: Record<string, string> = { read: "Text extracted", uncertain: "Check the reading", unavailable: "Reader unavailable", not_read: "No recorded reading", matches: "Text agrees", differs: "Compare with original", suggested: "Suggestion", not_checked: "Not checked" }

type Comparison = AssistanceReport["documents"][number]["comparisons"][number]
function currentComparison(c: Comparison, claims?: Record<string, string | number | null | undefined>): Comparison {
  if (!claims || !(c.field in claims)) return c
  const submitted = String(claims[c.field] ?? "").trim()
  const key = (v: string) => v.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "")
  return {...c, submitted: submitted || null, status: !c.read ? "not_read" : !submitted ? "suggested" : key(c.read) === key(submitted) ? "matches" : "differs"}
}

function currentIssues(doc: AssistanceReport["documents"][number], claims?: Record<string, string | number | null | undefined>) {
  const issues = doc.issues.filter(issue => {
    if (issue.code === "field_differs") return false
    const original = doc.comparisons.find(c => c.field === issue.field)
    return !(issue.code === "expired_submitted" && original && claims && original.field in claims && String(claims[original.field] ?? "") !== original.submitted)
  })
  for (const original of doc.comparisons) {
    const c = currentComparison(original, claims)
    if (c.status === "differs") issues.push({code: "field_differs", field: c.field, message: c.label + " differs between the OCR reading and submitted details. Compare both with the original; OCR can be wrong."})
  }
  return issues
}

export default function DocumentAssistancePanel({ report, onUse, claims }: { report?: AssistanceReport; claims?: Record<string, Record<string, string | number | null | undefined>>; onUse?: (field: string, value: string, kind: string) => void }) {
  if (!report?.documents?.length) return null
  return <section aria-label="Document assistance" className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
    <h3 className="font-semibold text-blue-950">Document assistance</h3>
    <p className="text-xs text-slate-600">Compare OCR readings with your details and the original photos. Text agreement does not verify authenticity or grant approval.</p>
    {report.documents.map(doc => {const issues = currentIssues(doc, claims?.[doc.kind]); return <details key={doc.kind} className="rounded-lg border border-slate-200 bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold text-blue-950">{doc.label} · {STATUS[doc.reading_status] ?? "Check original"}{issues.length ? ` · ${issues.length} item(s) to check` : ""}</summary>
      <div className="mt-3 space-y-3">
        {issues.map((issue, i) => <p key={issue.code + i} className="text-sm text-amber-900">{issue.message}</p>)}
        <div className="overflow-x-auto"><table className="pass-comparison-table w-full text-left text-xs"><thead><tr><th scope="col" className="p-2">Field</th><th scope="col" className="p-2">OCR reading</th><th scope="col" className="p-2">Submitted details</th><th scope="col" className="p-2">Check</th></tr></thead><tbody>
          {doc.comparisons.map(original => {const c = currentComparison(original, claims?.[doc.kind]); return <tr key={c.field} className="border-t border-slate-100 align-top"><th scope="row" className="p-2 font-medium">{c.label}</th><td data-label="OCR reading" className="p-2 break-words">{c.read ?? "Not read"}</td><td data-label="Submitted details" className="p-2 break-words">{c.submitted ?? "—"}</td><td data-label="Check" className="p-2">{STATUS[c.status] ?? "Check original"}{onUse && c.read && <button type="button" className="mt-1 block font-semibold text-blue-800" onClick={() => onUse(c.field, c.read!, doc.kind)}>Use suggestion for {c.label}</button>}</td></tr>})}
        </tbody></table></div>
      </div>
    </details>})}
  </section>
}
