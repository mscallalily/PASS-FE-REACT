import React, { useEffect, useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { Button, Modal } from "./ui"
import { apiRequest } from "../lib/apiClient"
import { formatCampusDate } from "../lib/datetime"
import { documentError } from "./LicenseDocumentUpdate"

type Choice = "or" | "cr" | "both"
const CHOICES: [Choice, string][] = [["or", "OR only"], ["cr", "CR only"], ["both", "OR and CR"]]

/**
 * Update Vehicle Documents modal for one registered vehicle: the OR only, the CR only, or both.
 * The server reads them (OCR) and replaces the documents only when every check passes and they
 * belong to this vehicle; the vehicle record and its RFID assignment stay the same.
 */
export default function VehicleDocumentUpdate({ id, plate, validUntil, onSaved, onClose }: {
  id: string
  plate: string
  validUntil?: string | null
  onSaved: (message: string) => void
  onClose: () => void
}) {
  const [choice, setChoice] = useState<Choice>("or"),
    [or, setOr] = useState<File | null>(null),
    [cr, setCr] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const writeLock = useRef(false),
    alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const wantsOr = choice !== "cr",
    wantsCr = choice !== "or"
  const ready = (!wantsOr || !!or) && (!wantsCr || !!cr)
  const choose = (next: Choice) => {
    setChoice(next)
    setError("")
    if (next === "cr") setOr(null)
    if (next === "or") setCr(null)
  }
  const close = () => {
    if (!writeLock.current) onClose()
  }
  const submit = async () => {
    if (busy || writeLock.current || !ready) return
    writeLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("vehicle_id", id)
      if (wantsOr && or) body.append("or_file", or)
      if (wantsCr && cr) body.append("cr_file", cr)
      const r = await apiRequest<{ message: string }>("/api/my/documents/vehicle", { method: "POST", body })
      if (alive.current) onSaved(r.message)
    } catch (e) {
      if (alive.current) setError(documentError(e, "The documents could not be checked. Try again."))
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <Modal open onClose={close} title="Update Vehicle Documents">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          <span className="font-mono font-bold text-[#132A4A]">{plate}</span>
          {validUntil && <> · Registration valid until <strong className="text-slate-800">{formatCampusDate(validUntil)}</strong></>}
        </p>
        <div role="radiogroup" aria-label="Document to update" className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1">
          {CHOICES.map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={choice === value} disabled={busy} onClick={() => choose(value)}
              className={`min-h-10 rounded-lg px-4 py-2 text-sm font-semibold ${choice === value ? "bg-[#132A4A] text-white shadow-sm" : "text-slate-600 hover:bg-white"}`}>
              {label}
            </button>
          ))}
        </div>
        {wantsOr && <FileUpload label="Official Receipt (OR)" file={or} onChange={f => { setOr(f); setError("") }} onError={setError} accept={IMAGE_ACCEPT} preview capture disabled={busy} />}
        {wantsCr && <FileUpload label="Certificate of Registration (CR)" file={cr} onChange={f => { setCr(f); setError("") }} onError={setError} accept={IMAGE_ACCEPT} preview capture disabled={busy} />}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-sm text-blue-800">
            <Loader2 size={15} className="animate-spin" /> Reading and checking the documents…
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-1">
          <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy || !ready} onClick={() => void submit()}>{busy ? "Checking…" : "Submit"}</Button>
        </div>
      </div>
    </Modal>
  )
}
