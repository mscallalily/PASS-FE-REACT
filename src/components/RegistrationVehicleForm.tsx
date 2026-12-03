import React, { useEffect, useRef, useState } from "react"
import FileUpload, { IMAGE_ACCEPT } from "./FileUpload"
import { uploadJson } from "../lib/http"
import { apiRequest } from "../lib/apiClient"

export type RegistrationVehicleFields = {
  plate_number: string
  vehicle_type: string
  make: string
  model: string
  color: string
  year_model: string
  registration_valid_from: string
  registration_valid_until: string
  ownership_relationship: string
  ownership_explanation: string
}
const EMPTY: RegistrationVehicleFields = {
  plate_number: "",
  vehicle_type: "",
  make: "",
  model: "",
  color: "",
  year_model: "",
  registration_valid_from: "",
  registration_valid_until: "",
  ownership_relationship: "owner",
  ownership_explanation: "",
}
export default function RegistrationVehicleForm({
  session,
  initial,
  types,
  revision,
  onSaved,
  onBack,
  onKeepSaved,
  upgradeLicense,
  retainCr = false,
}: {
  session?: { id: string; key: string }
  initial?: Partial<RegistrationVehicleFields>
  types?: string[]
  revision?: number
  onSaved: (data: any) => void
  onBack?: () => void
  onKeepSaved?: () => void
  upgradeLicense?: Record<string, string>
  retainCr?: boolean
}) {
  const [fields, setFields] = useState<RegistrationVehicleFields>({
    ...EMPTY,
    ...initial,
    year_model: String(initial?.year_model ?? ""),
  })
  const [cr, setCr] = useState<File | null>(null),
    [or, setOr] = useState<File | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [note, setNote] = useState("")
  const generation = useRef(0),
    alive = useRef(true),
    writeLock = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      generation.current++
    }
  }, [])
  const chooseCr = async (file: File | null) => {
    setCr(file)
    const version = ++generation.current
    if (!file || !session) return
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.append("document_type", "vehicle_cr")
      body.append("document", file)
      const result = await uploadJson<any>(
        `/api/registration/sessions/${session.id}/vehicle-autofill`,
        body,
        { "X-Registration-Key": session.key },
        () => {},
      )
      if (version !== generation.current) return
      const read = result.data?.fields ?? result.fields ?? {}
      setFields((previous) => ({
        ...previous,
        ...Object.fromEntries(
          [
            "plate_number",
            "make",
            "model",
            "color",
            "year_model",
            "vehicle_type",
          ]
            .filter((k) => read[k])
            .map((k) => [k, String(read[k])]),
        ),
      }))
      setNote(
        "Check the suggested details. Enter the current registration coverage from your OR/registration evidence; the CR is not assigned an invented expiry.",
      )
    } catch {
      if (version === generation.current)
        setNote(
          "Autofill is unavailable. Enter the details; the original documents will be reviewed together.",
        )
    } finally {
      if (version === generation.current) setBusy(false)
    }
  }
  const save = async () => {
    if (busy || writeLock.current || (!cr && !retainCr) || !or) return
    writeLock.current = true
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      Object.entries(fields).forEach(([key, value]) => {
        if (value !== "") body.append(key, value)
      })
      if (cr) body.append("cr_file", cr)
      body.append("or_file", or)
      if (upgradeLicense)
        Object.entries(upgradeLicense).forEach(([key, value]) =>
          body.append(key, value),
        )
      let result: any
      if (session)
        result = await uploadJson(
          `/api/registration/sessions/${session.id}/vehicle`,
          body,
          { "X-Registration-Key": session.key },
          () => {},
        )
      else {
        if (!upgradeLicense) {
          body.append("section", "vehicle")
          body.append("revision", String(revision))
        }
        result = await apiRequest(
          upgradeLicense
            ? "/api/registration/application/complete"
            : "/api/registration/application/correct",
          { method: "POST", body },
        )
      }
      if (alive.current) onSaved(result.data)
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Vehicle documents could not be saved.",
      )
    } finally {
      writeLock.current = false
      if (alive.current) setBusy(false)
    }
  }
  const ready =
    [
      "plate_number",
      "vehicle_type",
      "make",
      "model",
      "color",
      "registration_valid_from",
      "registration_valid_until",
    ].every((key) => fields[(key as keyof RegistrationVehicleFields)].trim()) &&
    fields.registration_valid_until >= fields.registration_valid_from &&
    (fields.ownership_relationship === "owner" ||
      !!fields.ownership_explanation.trim())
  return (
    <section className="space-y-4">
      <h3 className="text-lg font-semibold text-blue-950">Vehicle and OR/CR</h3>
      <p className="text-sm text-slate-600">
        Submit your first vehicle with your registration. Your ID, license and
        vehicle documents receive one consolidated review.
      </p>
      <FileUpload
        label={
          retainCr
            ? "CR replacement (only if changed)"
            : "Certificate of Registration (CR)"
        }
        file={cr}
        onChange={(file) => void chooseCr(file)}
        onError={setError}
        accept={IMAGE_ACCEPT}
        preview
        capture
        required={!retainCr}
        disabled={busy}
      />
      <FileUpload
        label="Current Official Receipt (OR)"
        file={or}
        onChange={setOr}
        onError={setError}
        accept={IMAGE_ACCEPT}
        preview
        capture
        required
        disabled={busy}
      />
      {!!note && <p className="rounded-xl bg-blue-50 p-3 text-sm">{note}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["plate_number", "Plate number"],
          ["make", "Make"],
          ["model", "Model / series"],
          ["color", "Color"],
          ["year_model", "Year model"],
          ["registration_valid_from", "Registration valid from"],
          ["registration_valid_until", "Registration valid until"],
        ].map(([key, label]) => (
          <label key={key} className="text-sm font-medium">
            {label}
            <input
              aria-label={label}
              type={
                key.startsWith("registration_")
                  ? "date"
                  : key === "year_model"
                    ? "number"
                    : "text"
              }
              value={fields[(key as keyof RegistrationVehicleFields)]}
              onChange={(e) =>
                setFields((p) => ({ ...p, [key]: e.target.value }))
              }
              disabled={busy}
              className="mt-1 w-full rounded-xl border p-3"
            />
          </label>
        ))}
      </div>
      <label className="block text-sm font-medium">
        Vehicle type
        <select
          aria-label="Vehicle type"
          value={fields.vehicle_type}
          onChange={(e) =>
            setFields((p) => ({ ...p, vehicle_type: e.target.value }))
          }
          disabled={busy}
          className="mt-1 w-full rounded-xl border p-3"
        >
          <option value="">Choose vehicle type</option>
          {(
            types ?? [
              "Motorcycle",
              "Sedan",
              "SUV",
              "Hatchback",
              "Pickup",
              "Van",
            ]
          ).map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Registered owner relationship
        <select
          value={fields.ownership_relationship}
          onChange={(e) =>
            setFields((p) => ({ ...p, ownership_relationship: e.target.value }))
          }
          disabled={busy}
          className="mt-1 w-full rounded-xl border p-3"
        >
          <option value="owner">I am the registered owner</option>
          <option value="family">Family-owned vehicle</option>
          <option value="authorized_user">Authorized user</option>
        </select>
      </label>
      {fields.ownership_relationship !== "owner" && (
        <label className="block text-sm">
          Explain your authorization to use this vehicle
          <textarea
            className="mt-1 w-full rounded-xl border p-3"
            value={fields.ownership_explanation}
            disabled={busy}
            onChange={(e) =>
              setFields((p) => ({
                ...p,
                ownership_explanation: e.target.value,
              }))
            }
          />
        </label>
      )}
      {!!error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void save()}
        disabled={busy || !ready || (!cr && !retainCr) || !or}
        className="w-full rounded-xl bg-blue-800 p-3 text-white disabled:opacity-50"
      >
        {busy ? "Saving documents…" : "Save vehicle and continue"}
      </button>
      {onKeepSaved && (
        <button
          type="button"
          onClick={onKeepSaved}
          disabled={busy}
          className="w-full rounded-xl border p-3"
        >
          Continue with saved vehicle
        </button>
      )}
      {onBack && (
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="w-full rounded-xl border p-3"
        >
          Back to license
        </button>
      )}
    </section>
  )
}
