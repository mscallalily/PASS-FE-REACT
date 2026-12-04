import React, { useEffect, useRef, useState } from "react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { apiRequest } from "../lib/apiClient"
import { fitPhotoForUpload } from "../lib/imagePrep"

/** Upload an updated driver's license. Accepted automatically when every check passes; otherwise the current license stays on file. */
export default function LicenseDocumentUpdate({ onSaved, onClose }: { onSaved: (message: string) => void; onClose: () => void }) {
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
      if (alive.current) setError(e instanceof Error ? e.message : "The license could not be checked.")
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
      <h3 className="font-bold">Upload updated driver&apos;s license</h3>
      <p className="text-sm">
        Upload a clear photo of the front of your renewed driver&apos;s license. It
        is checked automatically (readable, unexpired, name matches your
        institutional record, not registered to another account) and replaces
        the current license when every check passes.
      </p>
      <FileUpload label="Updated driver's license (front)" file={file} onChange={setFile} onError={setError} accept={IMAGE_ACCEPT} prepare={fitPhotoForUpload} preview capture disabled={busy} />
      {busy && (
        <p role="status" className="text-sm text-blue-800">
          Checking the license… this can take up to a minute.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button disabled={busy || !file} onClick={() => void submit()} className="rounded-lg bg-blue-800 p-3 text-white disabled:opacity-50">
        Upload and check
      </button>
      <button disabled={busy} onClick={onClose} className="ml-3 text-sm">
        Cancel
      </button>
    </section>
  )
}
