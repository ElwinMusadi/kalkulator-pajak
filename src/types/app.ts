/**
 * Kontrak endpoint untuk aplikasi Android. Aplikasi tidak menyimpan aturan
 * pajak sendiri: rumus, masa berlaku Pergub, dan pilihan form datang dari sini.
 */

import type { PergubRule } from "../lib/pergub.ts"
import type { ComponentTile, ResultDescription, ResultNotice } from "../lib/result-display.ts"
import type { AuthMeResponse } from "./auth.ts"
import type { BiayaLayananKey, JenisKendaraan, TaxCalculationResult, WarnaPlat } from "./tax.ts"

/** Token dikirim kembali sebagai `Authorization: Bearer`; web memakai cookie. */
export interface AppLoginResponse extends AuthMeResponse {
  token: string
}

export interface AndroidRelease {
  latestVersion: string
  latestCode: number
  /** Versi di bawah ini ditolak server (426 UPDATE_REQUIRED). */
  minimumCode: number
  /** null selama APK belum dirilis. */
  downloadUrl: string | null
}

/** Tanggal selalu 'YYYY-MM-DD' tanpa jam, agar zona waktu tidak menggeser hari. */
export interface CalculateTaxRequest {
  njkb: number
  njub?: number
  jenisKendaraan: JenisKendaraan
  /** Dari data kendaraan; tanpa nilai dipakai bobot bawaan jenisnya. */
  bobot?: number | null
  isiSilinder?: number | null
  jatuhTempoPajak: string
  jatuhTempoStnk: string
  tanggalBayar: string
  warnaPlat?: WarnaPlat | null
  isDomisiliGempa?: boolean
  isMutasiMasuk?: boolean
  isBayarOnline?: boolean
  isTembakRu?: boolean
  /** Hanya berlaku untuk Admin; lihat resolvePergub. */
  isUjiCoba?: boolean
  biayaLayanan?: Partial<Record<BiayaLayananKey, number>>
}

/** Keduanya null bila tanggal bayar di luar masa berlaku semua Pergub. */
export interface CalculateTaxResponse {
  result: TaxCalculationResult | null
  /** Siap tampil: aplikasi tidak menyusun kalimat atau rincian sendiri. */
  display: (ResultDescription & { tiles: ComponentTile[]; notices: ResultNotice[] }) | null
}

export interface TaxRulesResponse {
  /** Hari ini menurut WITA, bukan jam HP. */
  today: string
  /** Terisi selama belum ada Pergub untuk hari ini; kalkulator ditutup. */
  maintenance: { tahun: number; aturanTerakhir: PergubRule } | null
  pergub: readonly PergubRule[]
  jenisKendaraan: { value: JenisKendaraan; bobot: number; bergantungCc: boolean }[]
  warnaPlat: { value: WarnaPlat; label: string }[]
  biayaLayanan: { key: BiayaLayananKey; label: string }[]
  biayaLayananMax: number
}
