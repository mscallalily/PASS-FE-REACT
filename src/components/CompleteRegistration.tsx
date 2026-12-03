import React, { useEffect, useState } from "react"
import { apiRequest } from "../lib/apiClient"
import { useAuth } from "../context/AuthContext"
import RegistrationVehicleForm from "./RegistrationVehicleForm"

export default function CompleteRegistration() {
  const { refreshUser } = useAuth()
  const [fields, setFields] = useState<Record<string, string>>({
      license_number: "",
      birth_date: "",
      expiry_date: "",
    }),
    [ready, setReady] = useState(false),
    [error, setError] = useState("")
  useEffect(() => {
    const request = new AbortController()
    apiRequest<{ data: Record<string, string> }>(
      "/api/registration/application/prepare",
      { signal: request.signal },
    )
      .then((result) => {
        if (!request.signal.aborted) {
          setFields(
            Object.fromEntries(
              Object.entries(result.data).map(([k, v]) => [k, v ?? ""]),
            ),
          )
          setReady(true)
        }
      })
      .catch((e) => {
        if (!request.signal.aborted) setError(e.message)
      })
    return () => request.abort()
  }, [])
  return (
    <div className="my-5 space-y-4 rounded-xl border border-blue-200 p-4">
      <h2 className="font-bold text-blue-950">
        Complete one registration application
      </h2>
      <p className="text-sm">
        Your ID and license photo are already saved. Confirm the license fields
        and add your vehicle and OR/CR here. No new account or repeated ID
        upload is needed.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {ready && (
        <>
          {Object.entries(fields).map(([key, value]) => (
            <label key={key} className="block text-sm">
              {key.replace(/_/g, " ")}
              <input
                className="mt-1 w-full rounded-lg border p-3"
                value={value}
                type={key.endsWith("date") ? "date" : "text"}
                onChange={(e) =>
                  setFields((p) => ({ ...p, [key]: e.target.value }))
                }
              />
            </label>
          ))}
          <RegistrationVehicleForm
            upgradeLicense={fields}
            onSaved={() => void refreshUser().catch((e) => setError(e.message))}
          />
        </>
      )}
    </div>
  )
}
