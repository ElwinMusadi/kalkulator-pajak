/**
 * Pemberitahuan kendaraan yang muncul bersama total biaya: pajak masih aktif,
 * STNK habis, dan plat kuning.
 */

import assert from "node:assert/strict"
import { buildNotices, describeResult } from "../src/lib/result-display.ts"
import { calculateTax } from "../src/lib/tax-calculator.ts"
import type { TaxCalculatorInput } from "../src/types/tax.ts"

function pass(name: string) {
  console.log(`  ✓  ${name}`)
}

const day = (iso: string) => new Date(`${iso}T00:00:00`)

function notices(overrides: Partial<TaxCalculatorInput>) {
  const input: TaxCalculatorInput = {
    njkb: 20_000_000,
    njub: 0,
    bobot: 1,
    jenisKendaraan: "SEPEDA MOTOR",
    isiSilinder: 110,
    jatuhTempoPajak: day("2026-12-20"),
    jatuhTempoStnk: day("2029-12-20"),
    tanggalBayar: day("2026-12-01"),
    isDomisiliGempa: false,
    isTembakRu: false,
    warnaPlat: "hitam",
    ...overrides,
  }
  const result = calculateTax(input)
  return { list: buildNotices(input, result), result }
}

const kinds = (overrides: Partial<TaxCalculatorInput>) => notices(overrides).list.map(({ kind }) => kind)

// Pajak aktif: sama dengan status "Pajak Aktif" di rincian (lebih dari 90 hari lagi).
{
  assert.deepEqual(kinds({}), [], "jatuh tempo dekat, STNK masih berlaku")
  assert.deepEqual(kinds({ jatuhTempoPajak: day("2027-03-01") }), [], "tepat 90 hari lagi: waktunya bayar")
  const { list, result } = notices({ jatuhTempoPajak: day("2027-03-02") })
  assert.deepEqual(list.map(({ kind }) => kind), ["pajak-aktif"], "91 hari lagi")
  assert.equal(describeResult(result).statusLine, "Pajak Aktif")
  assert.match(list[0].paragraphs[0], /\*\*2 Maret 2027\*\*, masih \*\*91 hari lagi\*\*/)
  assert.match(list[0].paragraphs[1], /\*\*1 Desember 2026\*\*/)
  assert.deepEqual(kinds({ jatuhTempoPajak: day("2024-03-02") }), [], "menunggak bukan pajak aktif")
  pass("Pajak aktif: hanya bila status rinciannya juga Pajak Aktif")
}

// STNK habis dihitung dari tanggal bayar; hari terakhirnya masih berlaku.
{
  assert.deepEqual(kinds({ jatuhTempoStnk: day("2026-12-01") }), [], "berakhir hari ini")
  const motor = notices({ jatuhTempoStnk: day("2026-11-30") }).list
  assert.deepEqual(motor.map(({ kind }) => kind), ["stnk-habis"])
  assert.match(motor[0].paragraphs[0], /\*\*30 November 2026\*\*/)
  assert.match(motor[0].paragraphs[1].replace(/\u00a0/g, " "), /\*\*Rp 160\.000\*\*/, "PNBP STNK + TNKB motor")
  const mobil = notices({ jenisKendaraan: "MINIBUS", jatuhTempoStnk: day("2026-11-30") }).list
  assert.match(mobil[0].paragraphs[1].replace(/\u00a0/g, " "), /\*\*Rp 300\.000\*\*/, "PNBP STNK + TNKB mobil")
  pass("STNK habis: sejak sehari setelah berakhir, dengan biaya STNK dan TNKB yang benar")
}

// Beberapa keadaan sekaligus tetap satu modal, dan tanda tebal selalu berpasangan.
{
  const { list } = notices({
    jatuhTempoPajak: day("2027-06-01"),
    jatuhTempoStnk: day("2026-06-01"),
    warnaPlat: "kuning",
  })
  assert.deepEqual(list.map(({ kind }) => kind), ["pajak-aktif", "stnk-habis", "plat-kuning"])
  for (const text of list.flatMap(({ paragraphs }) => paragraphs)) {
    assert.equal(text.split("**").length % 2, 1, text)
  }
  pass("Keadaan yang bersamaan terkumpul dalam satu modal")
}

// Uji coba Admin selama maintenance.
{
  const input = { tanggalBayar: day("2027-01-01"), jatuhTempoPajak: day("2027-03-10") }
  assert.throws(() => notices(input), RangeError, "tanpa uji coba tidak ada hasil untuk 2027")
  const { result } = notices({ ...input, isUjiCoba: true })
  assert.deepEqual([result.pergub, result.isUjiCoba], ["64-2026", true])
  const text = describeResult(result)
  assert.equal(text.pergubLabel, "Pergub 64/2026 (uji coba)")
  assert.match(text.copyText, /UJI COBA/)
  const resmi = notices({ isUjiCoba: true }).result
  assert.equal(resmi.isUjiCoba, false, "tanggal yang masih punya Pergub tetap penetapan biasa")
  assert.doesNotMatch(describeResult(resmi).copyText, /UJI COBA/)
  pass("Uji coba: Pergub terakhir dipakai untuk 2027 dan hasilnya selalu bertanda uji coba")
}

console.log("\nSemua result notices tests: PASS ✓")
