/**
 * functions/api/njkb/[nopol].ts
 *
 * Cloudflare Pages Function — GET /api/njkb/:nopol
 *
 * Sumber utama: API Data Potensi (ApiVehicleDataSource). Bila Nopol TIDAK
 * DITEMUKAN di sana dan `SENACODE_API_KEY` terpasang, endpoint mencari ke API
 * Senacode sebagai cadangan (SenacodeVehicleDataSource, lihat lookupWithFallback).
 * Error Data Potensi (timeout, HTTP error, region_not_allowed) tidak memicu
 * cadangan. Tidak ada fallback D1. Nama endpoint `/api/njkb` dipertahankan agar
 * client dan cache lama tetap kompatibel. Query `?source=` lama (d1, api,
 * d1_then_api, api_then_d1, atau nilai lain) DIABAIKAN.
 *
 * Respons sukses (200):
 * {
 *   "nopol": "DH2506KA",
 *   "nama": "MARTINA GRACEANA ANGKAT",
 *   "jenis": "SEPEDA MOTOR",
 *   "jatuhTempoStnk": "2023-09-13",
 *   "jatuhTempoPajak": "2023-09-13",
 *   "njkb": 11500000,          // 0 bila njkbStatus=not_found (isi manual)
 *   "njub": 0,                 // potensi.njub; tidak ada → 0
 *   "bobot": 1,
 *   "warnaPlat": "putih" | "hitam" | "merah" | "kuning" | null,
 *   "originUpt": string | null, // label UPT asal (bukan alamat)
 *   "syncedAt": string | null,  // ISO-8601 UTC sinkronisasi dataset pusat; Senacode → null
 *   "ubahBentuk": string | null,// hanya Senacode: keterangan ubah bentuk (NJUB tidak tersedia)
 *   "source": "api" | "senacode",
 *   "njkbStatus": "matched" | "not_found"
 * }
 *
 * 404: { "message": "Data kendaraan tidak ditemukan." }
 * 400: { "message": "Nopol tidak valid." }
 * 401/403: { message, code: "UNAUTHENTICATED" | "FORBIDDEN" }
 * 402: { message, code: "SUBSCRIPTION_REQUIRED" } — tagihan langganan belum lunas.
 * 403: { message, code: "NJKB_REGION_NOT_ALLOWED" } — nopol di luar wilayah kunci API.
 * 5xx: { message, code? } — code NJKB_* (Data Potensi) atau SENACODE_* (cadangan
 *      gagal setelah Data Potensi tidak menemukan Nopol); lihat VehicleLookupErrorCode.
 */

import {
  ApiVehicleDataSource,
  lookupWithFallback,
  SenacodeVehicleDataSource,
} from "../../../src/services/vehicle-data/index.ts"
import { hasModules, VEHICLE_LOOKUP_REQUIRED_MODULES } from "../../../server/auth/permissions.ts"
import { billingStatus } from "../../../server/billing/service.ts"
import type { AppFunction, Env } from "../../../server/types.ts"

/*
 * Akses (auth via _middleware.ts → ctx.data.auth):
 * - 401 UNAUTHENTICATED bila tidak ada sesi.
 * - 403 FORBIDDEN bila tidak memiliki modul calculator + vehicle_lookup.api
 *   (tidak bergantung pada `?source`).
 */

const DEFAULT_ERROR_MESSAGE = "Terjadi kesalahan server. Coba lagi."

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json;charset=UTF-8",
      // Data per-user di balik autentikasi: jangan pernah di-cache shared/browser.
      "Cache-Control": status === 200 ? "private, no-store" : "no-store",
    },
  })
}

/** Nilai env pertama yang tidak kosong setelah trim: VEHICLE_* baru → alias NJKB_* lama. */
function envValue(...candidates: Array<string | undefined>): string | undefined {
  for (const value of candidates) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }
  return undefined
}

function createVehicleApiSource(env: Env): ApiVehicleDataSource {
  const timeoutRaw = envValue(env.VEHICLE_API_TIMEOUT_MS, env.NJKB_API_TIMEOUT_MS)
  return new ApiVehicleDataSource({
    baseUrl: envValue(env.VEHICLE_API_BASE_URL, env.NJKB_API_BASE_URL),
    // Kunci API Data Potensi: satu-satunya kredensial sejak Access dilepas (Fase 5, 2026-10-24).
    apiKey: envValue(env.POTENSI_API_KEY),
    // Number (bukan parseInt) agar "10abc" ditolak; adapter menyanitasi ke default 8000.
    timeoutMs: timeoutRaw === undefined ? undefined : Number(timeoutRaw),
  })
}

/** Sumber cadangan Senacode; null (fitur nonaktif) bila kunci belum dipasang. */
function createSenacodeSource(env: Env): SenacodeVehicleDataSource | null {
  const apiKey = envValue(env.SENACODE_API_KEY)
  if (!apiKey) return null
  const timeoutRaw = envValue(env.SENACODE_API_TIMEOUT_MS)
  return new SenacodeVehicleDataSource({
    url: envValue(env.SENACODE_API_URL),
    apiKey,
    timeoutMs: timeoutRaw === undefined ? undefined : Number(timeoutRaw),
  })
}

export const onRequestGet: AppFunction<"nopol"> = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) {
    return jsonResponse(
      { message: "Sesi tidak valid. Silakan login kembali.", code: "UNAUTHENTICATED" },
      401,
    )
  }

  const rawNopol = ctx.params["nopol"]
  const nopolParam = Array.isArray(rawNopol) ? rawNopol[0] : rawNopol ?? ""

  // Normalisasi: uppercase, hapus spasi dan karakter non-alfanumerik
  const nopol = nopolParam.toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9]/g, "")

  if (!nopol || nopol.length < 4 || nopol.length > 12) {
    return jsonResponse({ message: "Nopol tidak valid." }, 400)
  }

  // `?source` lama sengaja tidak dibaca: otorisasi dan sumber selalu API.
  if (!hasModules(auth.user, VEHICLE_LOOKUP_REQUIRED_MODULES)) {
    return jsonResponse(
      {
        message: "Anda tidak memiliki akses ke pencarian Data Kendaraan.",
        code: "FORBIDDEN",
      },
      403,
    )
  }

  if ((await billingStatus(ctx.env, auth.user))?.state === "due") {
    return jsonResponse(
      {
        message: "Langganan aplikasi belum dibayar. Selesaikan pembayaran untuk melanjutkan.",
        code: "SUBSCRIPTION_REQUIRED",
      },
      402,
    )
  }

  const startedAt = Date.now()

  try {
    const { result, fallback } = await lookupWithFallback(
      createVehicleApiSource(ctx.env),
      createSenacodeSource(ctx.env),
      nopol,
    )

    if (fallback !== "skipped") {
      // Pemakaian cadangan (kuota Senacode 30/menit) tanpa NOPOL atau payload.
      console.info(
        JSON.stringify({
          event: "vehicle_lookup_fallback",
          outcome: fallback,
          ...(result.status === "error" && result.code ? { code: result.code } : {}),
          elapsedMs: Date.now() - startedAt,
        }),
      )
    }

    if (result.status === "found") {
      return jsonResponse(result.data, 200)
    }

    if (result.status === "not_found") {
      return jsonResponse(
        { message: result.message ?? "Data kendaraan tidak ditemukan." },
        404
      )
    }

    // Prioritaskan message aman; Error mentah tidak pernah diteruskan.
    const errorMessage =
      result.message ??
      (typeof result.error === "string" ? result.error : undefined) ??
      DEFAULT_ERROR_MESSAGE
    const httpStatus = result.httpStatus ?? 500

    // Satu entri diagnostik terstruktur tanpa NOPOL, URL, host, credential, atau body.
    console.warn(
      JSON.stringify({
        event: "njkb_lookup_failed",
        code: result.code ?? "NJKB_LOOKUP_ERROR",
        httpStatus,
        ...(result.upstreamStatus !== undefined
          ? { upstreamStatus: result.upstreamStatus }
          : {}),
        elapsedMs: Date.now() - startedAt,
      }),
    )

    return jsonResponse(
      result.code
        ? { message: errorMessage, code: result.code }
        : { message: errorMessage },
      httpStatus,
    )
  } catch (err) {
    // Hanya typeof; name/message/stack dapat dikontrol pihak lain dan memuat detail sensitif.
    console.error(
      JSON.stringify({
        event: "njkb_resolver_exception",
        errorType: typeof err,
        elapsedMs: Date.now() - startedAt,
      }),
    )
    return jsonResponse({ message: DEFAULT_ERROR_MESSAGE }, 500)
  }
}
