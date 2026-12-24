/** Unit test aturan masa aktif langganan (WITA, satu bulan per pembayaran). */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  BILLING_AMOUNT,
  BILLING_NOTICE_DAYS,
  addDays,
  coverageEnd,
  firstDueFor,
  formatActiveUntil,
  formatCoverage,
  formatDate,
  isCalendarDate,
  resolveBilling,
  witaDate,
} from "../src/lib/billing-period.ts"

const pass = (name: string) => console.log(`  ✓  ${name}`)
const START = "2027-02-05"

function state(today: string, activeUntil: string | null = null, firstDue = START) {
  const { state, dueOn, startsOn } = resolveBilling(today, firstDue, activeUntil)
  return `${state} ${dueOn} ${startsOn}`
}

console.log("Menjalankan billing period tests...\n")

assert.equal(witaDate(Date.parse("2027-01-31T15:59:59Z")), "2027-01-31")
assert.equal(witaDate(Date.parse("2027-01-31T16:00:00Z")), "2027-02-01")
pass("Tanggal dihitung dalam WITA, bukan UTC")

for (const [value, expected] of [
  ["2027-02-05", true], ["2028-02-29", true], ["2027-02-29", false], ["2027-13-01", false],
  ["2027-02", false], ["2027-2-5", false], ["", false], [undefined, false], [20270205, false],
] as const) assert.equal(isCalendarDate(value), expected, String(value))
pass("Format tanggal divalidasi, termasuk 29 Februari")

for (const [start, end] of [
  ["2027-02-20", "2027-03-19"],
  ["2027-02-05", "2027-03-04"],
  ["2027-03-01", "2027-03-31"],
  ["2027-02-01", "2027-02-28"],
  ["2027-12-20", "2028-01-19"],
  ["2027-12-01", "2027-12-31"],
  ["2027-01-29", "2027-02-28"],
  ["2027-01-30", "2027-02-28"],
  ["2027-01-31", "2027-02-28"],
  ["2028-01-31", "2028-02-29"],
  ["2027-03-31", "2027-04-30"],
]) assert.equal(coverageEnd(start), end, start)
pass("Satu bulan berakhir sehari sebelum tanggal yang sama, atau di akhir bulan pendek")

// Semua tanggal mulai selama empat tahun: tidak ada bulan yang terpotong.
for (let day = "2027-01-01"; day < "2031-01-01"; day = addDays(day, 1)) {
  const length = (Date.parse(coverageEnd(day)) - Date.parse(day)) / 86_400_000 + 1
  assert.ok(length >= 28 && length <= 31, `${day}: ${length} hari`)
}
pass("Setiap pembayaran memberi 28–31 hari, dari tanggal mana pun dimulai")

assert.equal(state("2027-01-31"), "upcoming 2027-02-05 2027-02-05")
assert.equal(state("2027-02-01"), "reminder 2027-02-05 2027-02-05")
assert.equal(state("2027-02-04"), "reminder 2027-02-05 2027-02-05")
assert.equal(state("2027-02-05"), "due 2027-02-05 2027-02-05")
pass("Belum pernah bayar: pengingat 4 hari, lalu terkunci")

assert.equal(state("2027-02-20"), "due 2027-02-05 2027-02-20")
assert.equal(state("2027-02-20", "2027-03-19"), "paid 2027-03-20 2027-03-20")
assert.equal(state("2027-03-15", "2027-03-19"), "paid 2027-03-20 2027-03-20")
assert.equal(state("2027-03-16", "2027-03-19"), "reminder 2027-03-20 2027-03-20")
assert.equal(state("2027-03-19", "2027-03-19"), "reminder 2027-03-20 2027-03-20")
assert.equal(state("2027-03-20", "2027-03-19"), "due 2027-03-20 2027-03-20")
pass("Bayar tanggal 20 aktif sampai tanggal 19 bulan berikutnya")

// Bayar awal 17 Maret menyambung dari 20 Maret; bayar telat 25 Maret mulai 25 Maret.
assert.equal(coverageEnd(resolveBilling("2027-03-17", START, "2027-03-19").startsOn), "2027-04-19")
assert.equal(coverageEnd(resolveBilling("2027-03-25", START, "2027-03-19").startsOn), "2027-04-24")
assert.equal(state("2027-08-10", "2027-03-19"), "due 2027-03-20 2027-08-10")
pass("Bayar awal tidak kehilangan hari; hari terkunci dan bulan terlewat tidak ditagih")

assert.equal(firstDueFor("2026-12-25", START), "2027-02-05")
assert.equal(firstDueFor("2027-02-01", START), "2027-02-05")
assert.equal(firstDueFor("2027-02-20", START), "2027-02-24")
assert.equal(state("2027-02-20", null, "2027-02-24"), "reminder 2027-02-24 2027-02-24")
assert.equal(state("2027-02-24", null, "2027-02-24"), "due 2027-02-24 2027-02-24")
pass("User baru dipilih punya 4 hari, dan tidak ada yang terkunci sebelum tanggal mulai")

// Dicabut lalu dipilih lagi: sisa masa aktif tetap dihitung.
assert.equal(state("2027-03-01", "2027-03-19", "2027-03-05"), "paid 2027-03-20 2027-03-20")
assert.equal(state("2027-03-18", "2027-03-19", "2027-03-22"), "reminder 2027-03-22 2027-03-22")
pass("Memilih ulang user tidak menghapus masa aktif yang sudah dibayar")

assert.equal(formatDate("2027-02-05"), "5 Februari 2027")
assert.equal(formatActiveUntil("2027-03-01"), "28 Februari 2027")
assert.equal(formatCoverage("2027-02-20"), "20 Februari – 19 Maret 2027")
assert.equal(formatCoverage("2027-12-20"), "20 Desember 2027 – 19 Januari 2028")
assert.equal(formatCoverage("2027-03-01"), "1 – 31 Maret 2027")
pass("Label tanggal bahasa Indonesia")

const info = readFileSync(fileURLToPath(new URL("../info.html", import.meta.url).href), "utf8")
const harga = info.match(/Rp\s?[\d.]+\d/g) ?? []
assert.ok(harga.length > 0)
assert.deepEqual([...new Set(harga)], [`Rp${BILLING_AMOUNT.toLocaleString("id-ID")}`])
assert.match(info.replace(/\s+/g, " "), new RegExp(`${BILLING_NOTICE_DAYS} hari sebelum masa aktif habis`))
pass("Harga dan lama pengingat di halaman info publik sama dengan aturannya")

console.log("\n✅ Semua billing period tests lulus")
