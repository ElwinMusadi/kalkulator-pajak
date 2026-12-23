import { BOBOT_MAP, normalizeWarnaPlat } from "../../types/tax"
import type { VehicleData, VehicleLookupResult } from "../../types/tax"
import { parseIsiSilinder, parseOfficialWeight, sanitizeOriginUpt } from "./mapper"
import { normalizeNopol, parseApiDate } from "./utils"

type UnknownRecord = Record<string, unknown>
type LookupError = Extract<VehicleLookupResult, { status: "error" }>

/**
 * Bentuk respons API Senacode (`POST /kendaraan/`). Seluruh field `unknown`:
 * payload eksternal tidak dipercaya dan selalu divalidasi.
 *
 * - Ditemukan: `{ status: "success", count: 1, data: { … } }` (data objek).
 * - Tidak ditemukan: HTTP 404, `{ status: "success", count: 0, data: [] }` (data array).
 */
interface SenacodeResponse {
  status?: unknown
  count?: unknown
  data?: unknown
}

/**
 * Field kendaraan Senacode yang dipakai. Field lain (alamat, telp, no_rangka,
 * no_mesin, bpkb, penggunaan, merk, tipe, …) sengaja tidak pernah dibaca.
 */
interface SenacodeVehicle {
  no_polisi?: unknown
  nama?: unknown
  jenis?: unknown
  /** Jatuh tempo pajak, YYYY-MM-DD. */
  jatuh_tempo?: unknown
  /** Jatuh tempo STNK, DD-MM-YYYY. */
  jatuh_tempo_stnk?: unknown
  cc?: unknown
  warna_plat?: unknown
  uptd_asal?: unknown
  /** NJKB tampilan, mis. "12,600,000". */
  njkb?: unknown
  /** NJKB angka, mis. 12600000. */
  njkb_raw?: unknown
  njkb_detail?: unknown // { bobot?: "1.000" }
  rubah_bentuk?: unknown
  kode_rubah_bentuk?: unknown
}

/** Panjang maksimum keterangan ubah bentuk yang diteruskan ke frontend. */
export const UBAH_BENTUK_MAX_LENGTH = 80
/** Ubah bentuk tercatat, tetapi keterangannya tidak layak ditampilkan. */
export const UBAH_BENTUK_TANPA_KETERANGAN = "Tanpa keterangan"

function invalidPayload(detail?: string): LookupError {
  const message = detail
    ? `Respons API Senacode tidak valid: ${detail}.`
    : "Respons API Senacode tidak valid."
  return {
    status: "error",
    code: "SENACODE_INVALID_PAYLOAD",
    httpStatus: 502,
    error: message,
    message,
  }
}

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

/**
 * Rupiah Senacode → bilangan bulat Rupiah.
 * - `undefined` = field tidak ada (undefined, null, string kosong).
 * - `null` = ada tetapi tidak valid (negatif, pecahan, notasi asing).
 * Number harus safe integer ≥ 0. String boleh berpemisah ribuan koma
 * ("12,600,000") atau tanpa pemisah, dengan desimal nol opsional (".00").
 */
export function parseSenacodeRupiah(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null
  }
  if (typeof raw !== "string") return null
  const value = raw.trim()
  if (!value) return undefined
  const match = value.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.0+)?$/)
  if (!match) return null
  const integer = Number(match[1].replace(/,/g, ""))
  return Number.isSafeInteger(integer) ? integer : null
}

/**
 * NJKB dari `njkb_raw` (utama) dan `njkb` (tampilan).
 * - Keduanya valid tetapi berbeda → null (fail closed: data rusak tidak dipakai).
 * - `njkb_raw` ada tetapi rusak → null.
 * - `njkb_raw` tidak ada → nilai `njkb` (rusak → null).
 * - Keduanya tidak ada → 0 (NJKB diisi manual).
 */
export function resolveSenacodeNjkb(raw: unknown, formatted: unknown): number | null {
  const fromRaw = parseSenacodeRupiah(raw)
  const fromFormatted = parseSenacodeRupiah(formatted)
  if (fromRaw === null) return null
  if (fromRaw !== undefined) {
    if (typeof fromFormatted === "number" && fromFormatted !== fromRaw) return null
    return fromRaw
  }
  if (fromFormatted === null) return null
  return fromFormatted ?? 0
}

/**
 * Keterangan ubah bentuk: label pendek (≤ 80 karakter, huruf/angka/tanda baca
 * label). "-" dan nilai kosong berarti tidak ada ubah bentuk. Nilai tidak
 * layak tampil tetap ditandai sebagai ubah bentuk ("Tanpa keterangan").
 */
export function sanitizeUbahBentuk(label: unknown, code: unknown): string | null {
  const raw = nullableString(label) ?? nullableString(code)
  if (!raw || /^-+$/.test(raw)) return null
  const value = raw.replace(/\s+/g, " ")
  return value.length <= UBAH_BENTUK_MAX_LENGTH && /^[\p{L}\p{N} .,'()/&+:-]+$/u.test(value)
    ? value
    : UBAH_BENTUK_TANPA_KETERANGAN
}

/**
 * Bobot `njkb_detail.bobot` ("1.000" atau angka): `undefined` = tidak ada,
 * `null` = ada tetapi tidak valid (≤ 0, bukan angka).
 */
export function parseSenacodeBobot(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null
  if (typeof raw === "string" && !raw.trim()) return undefined
  return parseOfficialWeight(raw)
}

function bobotForJenis(jenis: string | null): number | null {
  const key = jenis?.toUpperCase()
  return key && key in BOBOT_MAP ? BOBOT_MAP[key as keyof typeof BOBOT_MAP] : null
}

/**
 * Mapping respons API Senacode ke VehicleData (sumber cadangan).
 *
 * Invarian keamanan (sama dengan Data Potensi):
 * - `no_polisi` (dinormalisasi) WAJIB sama dengan Nopol yang dicari.
 * - Lebih dari satu kendaraan → error; tidak pernah memilih salah satu.
 * - NJKB atau bobot yang ada tetapi rusak → 502 (fail closed).
 * - Hanya field aman yang dipetakan (tanpa alamat, telepon, rangka/mesin, BPKB).
 *
 * Senacode tidak memuat NJUB dan waktu sinkronisasi: `njub` = 0, `syncedAt` = null.
 */
export function mapSenacodeResponseToVehicleData(
  json: unknown,
  searchedNopol: string,
): VehicleLookupResult {
  const record = asRecord(json)
  if (!record) return invalidPayload()
  const payload = record as SenacodeResponse
  if (payload.status !== "success") return invalidPayload("status tidak dikenali")

  const { data, count } = payload
  const items: unknown[] = Array.isArray(data) ? data : data === undefined || data === null ? [] : [data]
  if (count !== undefined && (typeof count !== "number" || !Number.isInteger(count) || count < 0)) {
    return invalidPayload("jumlah data tidak valid")
  }
  if (items.length > 1 || (typeof count === "number" && count > 1)) {
    return invalidPayload("Nopol cocok dengan lebih dari satu kendaraan")
  }
  if (items.length === 0) {
    if (typeof count === "number" && count > 0) return invalidPayload("data kendaraan kosong")
    return { status: "not_found", message: "Data kendaraan tidak ditemukan." }
  }

  const item = asRecord(items[0]) as SenacodeVehicle | null
  if (!item) return invalidPayload("struktur data tidak valid")

  const expectedNopol = normalizeNopol(searchedNopol)
  const nopol = typeof item.no_polisi === "string" ? normalizeNopol(item.no_polisi) : ""
  if (!nopol || nopol.length < 4 || nopol !== expectedNopol) {
    return invalidPayload("nomor polisi tidak valid")
  }

  const njkbDetail = item.njkb_detail
  if (njkbDetail !== undefined && njkbDetail !== null && !asRecord(njkbDetail)) {
    return invalidPayload("struktur data tidak valid")
  }

  const njkb = resolveSenacodeNjkb(item.njkb_raw, item.njkb)
  if (njkb === null) return invalidPayload("nilai NJKB tidak valid")

  const jenis = nullableString(item.jenis)
  const officialBobot = parseSenacodeBobot(asRecord(njkbDetail)?.bobot)
  // Bobot ikut rumus pajak: nilai yang dikirim tetapi rusak tidak diganti diam-diam.
  if (officialBobot === null) return invalidPayload("nilai bobot tidak valid")
  // Tanpa bobot resmi: tabel bobot per jenis; NJKB 0 (isi manual) boleh bobot 1.
  const bobot = officialBobot ?? bobotForJenis(jenis) ?? (njkb > 0 ? null : 1.0)
  if (bobot === null) return invalidPayload("bobot kendaraan tidak tersedia")

  const vehicleData: VehicleData = {
    nopol,
    nama: nullableString(item.nama),
    jenis,
    jatuhTempoStnk: parseApiDate(item.jatuh_tempo_stnk),
    jatuhTempoPajak: parseApiDate(item.jatuh_tempo),
    njkb,
    njub: 0,
    bobot,
    isiSilinder: parseIsiSilinder(item.cc),
    warnaPlat: normalizeWarnaPlat(item.warna_plat),
    originUpt: sanitizeOriginUpt(item.uptd_asal),
    syncedAt: null,
    ubahBentuk: sanitizeUbahBentuk(item.rubah_bentuk, item.kode_rubah_bentuk),
    source: "senacode",
    njkbStatus: njkb > 0 ? "matched" : "not_found",
  }
  return { status: "found", source: "senacode", data: vehicleData }
}
