import React, { useEffect, useRef, useState } from "react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { apiRequest } from "../lib/apiClient"

/** Upload an updated OR, CR, or both for a registered vehicle. Accepted automatically when every check passes. */
export default function VehicleDocumentUpdate({
  id,
  plate,
  onSaved,
  onClose,
}: {
  id: string
  plate: string
  onSaved: (message: string) => void
  onClose: () => void
}) {
  const [or, setOr] = useState<File | null>(null),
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
  const submit = async () => {
    if (busy || writeLock.current || (!or && !cr)) return
    writeLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("vehicle_id", id)
      if (or) body.append("or_file", or)
      if (cr) body.append("cr_file", cr)
      const r = await apiRequest<{ message: string }>("/api/my/documents/vehicle", { method: "POST", body })
      if (alive.current) onSaved(r.message)
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "The documents could not be checked.")
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
      <h3 className="font-bold">Upload updated OR/CR · {plate}</h3>
      <p className="text-sm">
        Upload the updated OR, CR, or both for this vehicle. They are checked
        automatically and replace the current documents when every check
        passes. Your account, vehicle and RFID sticker stay the same. A
        different vehicle must be registered separately.
      </p>
      <FileUpload label="Updated OR" file={or} onChange={setOr} onError={setError} accept={IMAGE_ACCEPT} preview capture disabled={busy} />
      <FileUpload label="Updated CR" file={cr} onChange={setCr} onError={setError} accept={IMAGE_ACCEPT} preview capture disabled={busy} />
      {busy && (
        <p role="status" className="text-sm text-blue-800">
          Checking the documents… this can take up to a minute.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button disabled={busy || (!or && !cr)} onClick={() => void submit()} className="rounded-lg bg-blue-800 p-3 text-white disabled:opacity-50">
        Upload and check
      </button>
      <button disabled={busy} onClick={onClose} className="ml-3 text-sm">
        Cancel
      </button>
    </section>
  )
}
