import {
  discardResponseBody,
  isValidNjkbBaseUrl,
  parseRetryAfterSeconds,
  sanitizeTimeoutMs,
} from "./api-source"
import { mapSenacodeResponseToVehicleData } from "./senacode-mapper"
import type { VehicleDataSource, VehicleLookupResult } from "./types"
import { normalizeNopol } from "./utils"

/** Endpoint pencarian Nopol API Senacode (POST, body `{ nopol }`). */
export const SENACODE_DEFAULT_URL = "https://api.senacode.my.id/kendaraan/"
/** Senacode butuh 3–6 detik untuk data yang ditemukan; 10 detik memberi ruang. */
export const SENACODE_DEFAULT_TIMEOUT_MS = 10_000
/** `x-ratelimit-reset` di atas ini dianggap bukan hitungan detik (mis. epoch). */
const MAX_RESET_SECONDS = 3_600

export interface SenacodeVehicleDataSourceConfig {
  /** URL endpoint lengkap; kosong = SENACODE_DEFAULT_URL. */
  url?: string
  /** Kunci API untuk header `X-Api-Key`. */
  apiKey?: string
  timeoutMs?: number
  /** Custom fetch (pengujian). */
  customFetch?: typeof fetch
}

type LookupError = Extract<VehicleLookupResult, { status: "error" }>
type LookupErrorMetadata = Pick<LookupError, "code" | "httpStatus" | "upstreamStatus">

function errorResult(message: string, metadata: LookupErrorMetadata = {}): LookupError {
  return { status: "error", error: message, message, ...metadata }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError"
}

/** Detik tunggu dari `Retry-After`, atau `x-ratelimit-reset` (detik menuju reset). */
function retryAfterSeconds(headers: Headers): number | null {
  const retryAfter = parseRetryAfterSeconds(headers.get("retry-after"))
  if (retryAfter !== null) return retryAfter
  const reset = Number(headers.get("x-ratelimit-reset")?.trim())
  return Number.isInteger(reset) && reset > 0 && reset <= MAX_RESET_SECONDS ? reset : null
}

/**
 * Adapter server-to-server API Senacode, dipakai sebagai sumber CADANGAN bila
 * Nopol tidak ditemukan di API Data Potensi.
 *
 * Kebijakan:
 * - POST JSON `{ nopol }` dengan header `X-Api-Key`; timeout default 10 detik.
 * - Tanpa retry: kuota Senacode 30 permintaan/menit per kunci dipakai bersama.
 * - HTTP 404 → not_found. HTTP 400 (format Nopol tidak dikenali Senacode) juga
 *   not_found: Nopol sudah divalidasi endpoint, jadi artinya Senacode tidak dapat
 *   mencarinya dan petugas melengkapi data secara manual.
 * - 401/403 → SENACODE_AUTH_ERROR; 429 → pesan tunggu dari Retry-After /
 *   x-ratelimit-reset; 3xx tidak diikuti agar kunci tidak diteruskan.
 * - Body yang tidak dipakai dibatalkan; tidak ada log credential, Nopol, atau payload.
 */
export class SenacodeVehicleDataSource implements VehicleDataSource {
  readonly name = "senacode" as const
  private config: SenacodeVehicleDataSourceConfig

  constructor(config: SenacodeVehicleDataSourceConfig = {}) {
    this.config = config
  }

  async lookup(rawNopol: string): Promise<VehicleLookupResult> {
    const nopol = normalizeNopol(rawNopol)
    if (!nopol || nopol.length < 4 || nopol.length > 12) {
      return errorResult("Nopol tidak valid.")
    }

    const url = this.config.url?.trim() || SENACODE_DEFAULT_URL
    const apiKey = this.config.apiKey?.trim()
    if (!isValidNjkbBaseUrl(url) || !apiKey) {
      return errorResult("Konfigurasi API Senacode belum lengkap.", {
        code: "SENACODE_CONFIG_ERROR",
        httpStatus: 500,
      })
    }

    const timeoutMs = sanitizeTimeoutMs(this.config.timeoutMs, SENACODE_DEFAULT_TIMEOUT_MS)
    const fetchFn = this.config.customFetch ?? fetch
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Api-Key": apiKey,
        },
        body: JSON.stringify({ nopol }),
        signal: controller.signal,
        redirect: "manual",
      })

      if (response.status === 404 || response.status === 400) {
        await discardResponseBody(response)
        return { status: "not_found", message: "Data kendaraan tidak ditemukan." }
      }

      if (response.status === 401 || response.status === 403) {
        await discardResponseBody(response)
        return errorResult("API Senacode menolak kunci API server.", {
          code: "SENACODE_AUTH_ERROR",
          httpStatus: 502,
          upstreamStatus: response.status,
        })
      }

      if (response.status === 429) {
        await discardResponseBody(response)
        const seconds = retryAfterSeconds(response.headers)
        return errorResult(
          seconds
            ? `Batas pencarian API Senacode tercapai. Coba lagi setelah ${seconds} detik.`
            : "Batas pencarian API Senacode tercapai. Coba lagi beberapa saat lagi.",
          { code: "SENACODE_UPSTREAM_HTTP_ERROR", httpStatus: 502, upstreamStatus: 429 },
        )
      }

      if (!response.ok) {
        // Termasuk 3xx (redirect manual): body dan Location tidak dibaca.
        await discardResponseBody(response)
        return errorResult(`API Senacode mengembalikan status HTTP ${response.status}.`, {
          code: "SENACODE_UPSTREAM_HTTP_ERROR",
          httpStatus: response.status === 503 ? 503 : response.status === 504 ? 504 : 502,
          upstreamStatus: response.status,
        })
      }

      const invalidPayload = errorResult("Respons API Senacode bukan JSON yang valid.", {
        code: "SENACODE_INVALID_PAYLOAD",
        httpStatus: 502,
        upstreamStatus: response.status,
      })
      const contentType = response.headers.get("content-type") ?? ""
      if (!contentType.toLowerCase().includes("application/json")) {
        await discardResponseBody(response)
        return invalidPayload
      }

      let json: unknown
      try {
        json = await response.json()
      } catch (error) {
        if (isAbortError(error)) throw error
        return invalidPayload
      }
      return mapSenacodeResponseToVehicleData(json, nopol)
    } catch (error: unknown) {
      if (isAbortError(error)) {
        return errorResult(
          `API Senacode tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik.`,
          { code: "SENACODE_CLIENT_TIMEOUT", httpStatus: 504 },
        )
      }
      return errorResult("Gagal menghubungi API Senacode.", {
        code: "SENACODE_NETWORK_ERROR",
        httpStatus: 502,
      })
    } finally {
      clearTimeout(timer)
    }
  }
}
