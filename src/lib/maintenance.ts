/**
 * src/lib/maintenance.ts
 *
 * Mode maintenance diturunkan dari tabel aturan pajak (PERGUB_RULES), bukan
 * sakelar terpisah: begitu Pergub terakhir berakhir dan belum ada Pergub baru
 * untuk hari ini, kalkulator ditutup. Menambahkan Pergub baru ke tabel lalu
 * merilisnya otomatis mengakhiri maintenance.
 */

import { format, isValid } from "date-fns"
import { PERGUB_RULES, type PergubRule } from "./pergub.ts"

export interface MaintenanceInfo {
  /** Tahun Pergub yang sedang ditunggu (tahun berjalan). */
  tahun: number
  /** Pergub terakhir yang sudah berakhir. */
  aturanTerakhir: PergubRule
}

/**
 * Null bila ada Pergub yang berlaku hari ini. Tanggal sebelum Pergub pertama
 * (jam perangkat keliru) bukan maintenance; form tetap memberi peringatan
 * "Di Luar Masa Berlaku".
 */
export function getMaintenance(
  now: Date,
  rules: readonly PergubRule[] = PERGUB_RULES,
): MaintenanceInfo | null {
  if (!isValid(now)) return null
  const hari = format(now, "yyyy-MM-dd")
  if (rules.some((rule) => hari >= rule.mulai && hari <= rule.sampai)) return null
  const aturanTerakhir = rules.filter((rule) => rule.sampai < hari).at(-1)
  return aturanTerakhir ? { tahun: now.getFullYear(), aturanTerakhir } : null
}
