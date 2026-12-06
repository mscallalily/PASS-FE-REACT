import React, { useEffect, useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { Button, Modal } from "./ui"
import { ApiError, apiRequest } from "../lib/apiClient"
import { fitPhotoForUpload } from "../lib/imagePrep"
import { formatCampusDate } from "../lib/datetime"

/** The specific reason from a failed check (validation message), else the request error. */
export function documentError(e: unknown, fallback: string): string {
  if (e instanceof ApiError && Object.keys(e.fieldErrors).length) return Object.values(e.fieldErrors)[0]
  return e instanceof Error ? e.message : fallback
}

/**
 * Update Driver's License modal. The server reads the photo (OCR) and replaces the license on
 * file only when every check passes; otherwise the current license stays and the reason is shown.
 */
export default function LicenseDocumentUpdate({ expiryDate, onSaved, onClose }: { expiryDate?: string | null; onSaved: (message: string) => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null),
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
  const close = () => {
    if (!writeLock.current) onClose()
  }
  const submit = async () => {
    if (busy || writeLock.current || !file) return
    writeLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("license_file", file)
      const r = await apiRequest<{ message: string }>("/api/my/documents/license", { method: "POST", body })
      if (alive.current) onSaved(r.message)
    } catch (e) {
      if (alive.current) setError(documentError(e, "The license could not be checked. Try again."))
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <Modal open onClose={close} title="Update Driver's License">
      <div className="space-y-4">
        {expiryDate && (
          <p className="text-sm text-slate-600">
            Current expiration: <strong className="text-slate-800">{formatCampusDate(expiryDate)}</strong>
          </p>
        )}
        <FileUpload label="Driver's license (front)" file={file} onChange={f => { setFile(f); setError("") }} onError={setError} accept={IMAGE_ACCEPT} prepare={fitPhotoForUpload} preview capture disabled={busy} />
        {busy && (
          <p role="status" className="flex items-center gap-2 text-sm text-blue-800">
            <Loader2 size={15} className="animate-spin" /> Reading and checking the license…
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-1">
          <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy || !file} onClick={() => void submit()}>{busy ? "Checking…" : "Submit"}</Button>
        </div>
      </div>
    </Modal>
  )
}
