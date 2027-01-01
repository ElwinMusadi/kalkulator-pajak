/**
 * Memeriksa isian perhitungan dari aplikasi. Urutan dan pesan validasi sama
 * dengan form web; izin yang tidak dimiliki user dianggap tidak diisi.
 */

import { parseISO } from "date-fns"
import { isCalendarDate } from "../../src/lib/billing-period.ts"
import { bergantungCc } from "../../src/lib/swdkllj.ts"
import type { AuthUser } from "../../src/types/auth.ts"
import {
  BIAYA_LAYANAN_KEYS,
  BIAYA_LAYANAN_LABEL,
  BIAYA_LAYANAN_MAX,
  BOBOT_MAP,
  DEFAULT_WARNA_PLAT,
  isWarnaPlat,
  type BiayaLayanan,
  type JenisKendaraan,
  type TaxCalculatorInput,
} from "../../src/types/tax.ts"
import { hasModules } from "../auth/permissions.ts"

const NILAI_MAX = 1_000_000_000_000
const BOBOT_MAX = 10
const CC_MAX = 50_000

export type TaxInputResult =
  | { ok: true; value: TaxCalculatorInput }
  | { ok: false; message: string }

const invalid = (message: string): TaxInputResult => ({ ok: false, message })

const isNumberIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && value >= min && value <= max

const isJenis = (value: unknown): value is JenisKendaraan =>
  typeof value === "string" && Object.hasOwn(BOBOT_MAP, value)

/** 'YYYY-MM-DD' → tengah malam lokal, sama dengan tanggal dari pemilih di web. */
const readDate = (value: unknown): Date | null => (isCalendarDate(value) ? parseISO(value) : null)

export function parseTaxInput(body: Record<string, unknown>, user: AuthUser): TaxInputResult {
  const { njkb, njub = 0, jenisKendaraan, isiSilinder } = body
  if (!isNumberIn(njkb, 0, NILAI_MAX) || njkb === 0) {
    return invalid("NJKB harus diisi dengan nilai lebih dari 0.")
  }
  if (!isNumberIn(njub, 0, NILAI_MAX)) return invalid("NJUB tidak valid.")
  if (!isJenis(jenisKendaraan)) return invalid("Pilih jenis kendaraan.")

  // Data kendaraan bisa berisi bobot 0; sama dengan web, dipakai bobot jenisnya.
  const bobot = body.bobot || BOBOT_MAP[jenisKendaraan]
  if (!isNumberIn(bobot, 0, BOBOT_MAX)) return invalid("Bobot kendaraan tidak valid.")

  const cc = isNumberIn(isiSilinder, 1, CC_MAX) && Number.isInteger(isiSilinder) ? isiSilinder : null
  if (cc === null && bergantungCc(jenisKendaraan)) {
    return invalid("Isi CC (isi silinder) kendaraan untuk menentukan golongan SWDKLLJ.")
  }

  const jatuhTempoPajak = readDate(body.jatuhTempoPajak)
  if (!jatuhTempoPajak) return invalid("Isi tanggal jatuh tempo pajak.")
  const jatuhTempoStnk = readDate(body.jatuhTempoStnk)
  if (!jatuhTempoStnk) return invalid("Isi tanggal jatuh tempo STNK.")
  const tanggalBayar = readDate(body.tanggalBayar)
  if (!tanggalBayar) return invalid("Isi tanggal pembayaran.")

  const warnaPlat = body.warnaPlat ?? DEFAULT_WARNA_PLAT
  if (!isWarnaPlat(warnaPlat)) return invalid("Warna plat tidak valid.")

  const biayaLayanan: BiayaLayanan = {}
  if (hasModules(user, ["fees.bbn_mutasi"])) {
    const biaya = (body.biayaLayanan ?? {}) as Record<string, unknown>
    for (const key of BIAYA_LAYANAN_KEYS) {
      const value = biaya[key] ?? 0
      if (!isNumberIn(value, 0, BIAYA_LAYANAN_MAX) || !Number.isInteger(value)) {
        return invalid(`${BIAYA_LAYANAN_LABEL[key]}: nominal tidak valid. Periksa kembali nominalnya.`)
      }
      biayaLayanan[key] = value
    }
  }

  return {
    ok: true,
    value: {
      njkb,
      njub,
      bobot,
      jenisKendaraan,
      isiSilinder: cc,
      jatuhTempoPajak,
      jatuhTempoStnk,
      tanggalBayar,
      isDomisiliGempa: body.isDomisiliGempa === true,
      isMutasiMasuk: body.isMutasiMasuk === true,
      isBayarOnline: body.isBayarOnline === true,
      isTembakRu: body.isTembakRu === true && hasModules(user, ["facility.tembak_ru"]),
      isUjiCoba: body.isUjiCoba === true && user.role === "admin",
      warnaPlat,
      biayaLayanan,
    },
  }
}
