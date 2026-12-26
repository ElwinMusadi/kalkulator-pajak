/**
 * Tipe server bersama untuk Pages Functions (bukan bagian kontrak frontend).
 */

import type { AuthUser } from "../src/types/auth.ts"

export interface Env {
  DB: D1Database
  /** API Data Kendaraan pusat (diutamakan). Alias NJKB_* lama tetap dibaca bila kosong. */
  VEHICLE_API_BASE_URL?: string
  VEHICLE_API_TIMEOUT_MS?: string
  /** @deprecated alias kompatibilitas; gunakan VEHICLE_*. */
  NJKB_API_BASE_URL?: string
  NJKB_API_TIMEOUT_MS?: string
  /**
   * Kunci API Data Potensi (`ptn_…`), dikirim sebagai `Authorization: Bearer`. Satu-satunya
   * kredensial sejak Access dilepas (2026-10-24). Secret Pages khusus server; jangan pernah memakai awalan VITE_.
   */
  POTENSI_API_KEY?: string
  /**
   * API Senacode, sumber CADANGAN bila Nopol tidak ada di Data Potensi. Kunci
   * dikirim sebagai header `X-Api-Key` (secret Pages khusus server, tanpa awalan
   * VITE_). Tanpa kunci, cadangan nonaktif dan perilaku lookup tidak berubah.
   * URL (default https://api.senacode.my.id/kendaraan/) dan timeout (default
   * 10000 ms) opsional.
   */
  SENACODE_API_KEY?: string
  SENACODE_API_URL?: string
  SENACODE_API_TIMEOUT_MS?: string
  /**
   * Kunci VAPID Web Push (scripts/generate-vapid-keys.ts): publik base64url,
   * privat base64url (secret Pages), dan subject `mailto:`/`https:`. Tanpa
   * ketiganya notifikasi dinonaktifkan; pengumuman tetap tersimpan.
   */
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  /**
   * Notifikasi aplikasi Android: isi utuh berkas JSON akun layanan Firebase
   * (secret Pages). Tanpa ini aplikasi tidak menawarkan notifikasi.
   */
  FCM_SERVICE_ACCOUNT?: string
  /**
   * Langganan bulanan. `SUBSCRIPTION_START_DATE` ('YYYY-MM-DD', tanggal terkunci
   * paling awal) adalah sakelarnya: kosong = seluruh fitur nonaktif. QRIS dibuat
   * lewat Midtrans; bila `MIDTRANS_SERVER_KEY` (production) kosong, dipakai
   * kunci dan server sandbox.
   */
  SUBSCRIPTION_START_DATE?: string
  MIDTRANS_SERVER_KEY?: string
  MIDTRANS_SERVER_KEY_SANDBOX?: string
}

export interface AuthSession {
  id: string
  isPetugas: boolean
}

export interface AuthContext {
  user: AuthUser
  session: AuthSession
}

/** Data yang dititipkan middleware `/api` ke handler melalui `ctx.data`. */
export type AppData = {
  auth?: AuthContext
}

export type AppFunction<Params extends string = string> = PagesFunction<Env, Params, AppData>
