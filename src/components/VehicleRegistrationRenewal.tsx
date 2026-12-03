import React, { useEffect, useRef, useState } from "react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { apiRequest } from "../lib/apiClient"

export default function VehicleRegistrationRenewal({
  id,
  plate,
  onSaved,
  onClose,
}: {
  id: string
  plate: string
  onSaved: () => void
  onClose: () => void
}) {
  const [or, setOr] = useState<File | null>(null),
    [cr, setCr] = useState<File | null>(null),
    [from, setFrom] = useState(""),
    [until, setUntil] = useState(""),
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
    if (busy || writeLock.current || !or) return
    writeLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("or_document", or)
      if (cr) body.append("cr_document", cr)
      body.append("registration_valid_from", from)
      body.append("registration_valid_until", until)
      await apiRequest(`/api/vehicles/${id}/renew-registration`, {
        method: "POST",
        body,
      })
      if (alive.current) onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit renewal.")
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
      <h3 className="font-bold">Renew registration · {plate}</h3>
      <p className="text-sm">
        Upload the current OR and registration coverage. Your accepted CR is
        reused unless you replace it. Your account, vehicle identity and
        existing RFID remain the same. Entry waits for the vehicle renewal
        review.
      </p>
      <FileUpload
        label="Current OR"
        file={or}
        onChange={setOr}
        onError={setError}
        accept={IMAGE_ACCEPT}
        preview
        capture
        disabled={busy}
      />
      <FileUpload
        label="CR replacement (only if changed)"
        file={cr}
        onChange={setCr}
        onError={setError}
        accept={IMAGE_ACCEPT}
        preview
        capture
        disabled={busy}
      />
      <label className="block text-sm">
        Registration valid from
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          disabled={busy}
          className="mt-1 w-full rounded-lg border p-3"
        />
      </label>
      <label className="block text-sm">
        Registration valid until
        <input
          type="date"
          value={until}
          onChange={(e) => setUntil(e.target.value)}
          disabled={busy}
          className="mt-1 w-full rounded-lg border p-3"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        disabled={busy || !or || !from || !until}
        onClick={() => void submit()}
        className="rounded-lg bg-blue-800 p-3 text-white disabled:opacity-50"
      >
        Submit renewal
      </button>
      <button disabled={busy} onClick={onClose} className="ml-3 text-sm">
        Cancel
      </button>
    </section>
  )
}
