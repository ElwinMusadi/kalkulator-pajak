import type { VehicleDataSource, VehicleLookupResult } from "./types"

/**
 * Apa yang terjadi pada sumber cadangan:
 * - skipped: sumber utama menemukan data atau error (cadangan tidak dipanggil).
 * - unconfigured: sumber utama tidak menemukan data, cadangan belum dikonfigurasi.
 * - found / not_found / error: hasil sumber cadangan.
 */
export type VehicleFallbackOutcome = "skipped" | "unconfigured" | "found" | "not_found" | "error"

export interface VehicleFallbackLookup {
  result: VehicleLookupResult
  fallback: VehicleFallbackOutcome
}

/**
 * Data Potensi tetap sumber utama. Sumber cadangan (Senacode) HANYA dipanggil
 * bila sumber utama menjawab "tidak ditemukan":
 * - Utama found → hasil utama (cadangan tidak dipanggil).
 * - Utama error (timeout, HTTP error, region_not_allowed, payload rusak) → error
 *   utama apa adanya, tanpa cadangan.
 * - Utama not_found + cadangan found → data cadangan.
 * - Utama not_found + cadangan not_found → not_found utama.
 * - Utama not_found + cadangan error → error cadangan, dengan pesan yang
 *   menjelaskan bahwa Data Potensi tidak memuat Nopol tersebut. Tidak
 *   dilaporkan sebagai "tidak ditemukan" karena data mungkin ada di cadangan.
 */
export async function lookupWithFallback(
  primary: VehicleDataSource,
  fallback: VehicleDataSource | null,
  nopol: string,
): Promise<VehicleFallbackLookup> {
  const primaryResult = await primary.lookup(nopol)
  if (primaryResult.status !== "not_found") {
    return { result: primaryResult, fallback: "skipped" }
  }
  if (!fallback) return { result: primaryResult, fallback: "unconfigured" }

  const fallbackResult = await fallback.lookup(nopol)
  if (fallbackResult.status === "found") {
    return { result: fallbackResult, fallback: "found" }
  }
  if (fallbackResult.status === "not_found") {
    return { result: primaryResult, fallback: "not_found" }
  }

  const reason =
    fallbackResult.message ??
    (typeof fallbackResult.error === "string" ? fallbackResult.error : "Sumber cadangan gagal.")
  const message = `Nopol tidak ada di Data Potensi, dan sumber cadangan gagal: ${reason} Coba lagi atau lengkapi data secara manual.`
  return {
    result: { ...fallbackResult, error: message, message },
    fallback: "error",
  }
}
