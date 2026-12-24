import { useState } from "react"
import { isApiError } from "@/lib/http"

function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.message
  return "Terjadi kesalahan tak terduga. Coba lagi."
}

/** Menjalankan mutasi dengan state submitting/error yang konsisten. */
export function useMutation() {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>): Promise<boolean> {
    setSubmitting(true)
    setError(null)
    try {
      await action()
      return true
    } catch (err) {
      // 401 ditangani AuthProvider (kembali ke login); tidak perlu pesan di sini.
      if (!(isApiError(err) && err.status === 401)) setError(errorMessage(err))
      setSubmitting(false)
      return false
    }
  }

  return { submitting, error, setError, run }
}
