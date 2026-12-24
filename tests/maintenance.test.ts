/**
 * Mode maintenance: aktif otomatis saat tidak ada Pergub yang berlaku hari
 * ini, dan berakhir begitu Pergub baru ditambahkan ke tabel aturan.
 */

import assert from "node:assert/strict"
import { getMaintenance } from "../src/lib/maintenance.ts"
import { formatTanggalPergub, resolvePergub, type PergubRule } from "../src/lib/pergub.ts"

function pass(name: string) {
  console.log(`  ✓  ${name}`)
}

const lama: PergubRule = {
  id: "64-2026",
  label: "Pergub Uji Lama",
  shortLabel: "Uji Lama",
  mulai: "2026-11-01",
  sampai: "2026-12-31",
  diskonTunggakanPersen: { umum: 100, gempa: null },
  diskonOnlinePersen: null,
  hapusDendaSwdklljTunggakan: true,
}
const baru: PergubRule = { ...lama, label: "Pergub Uji Baru", mulai: "2027-01-05", sampai: "2027-12-31" }

// Batas hari kalender perangkat, tepat pada pergantian tahun.
{
  assert.equal(getMaintenance(new Date("2026-12-31T23:59:59"), [lama]), null)
  const info = getMaintenance(new Date("2027-01-01T00:00:00"), [lama])
  assert.equal(info?.tahun, 2027)
  assert.equal(info?.aturanTerakhir.label, "Pergub Uji Lama")
  pass("aktif tepat 1 Januari 00.00, tidak pada 31 Desember 23.59.59")
}

// Pergub baru: maintenance bertahan sampai tanggal mulainya, lalu berakhir.
{
  const rules = [lama, baru]
  assert.equal(getMaintenance(new Date("2027-01-04T23:59:59"), rules)?.aturanTerakhir.label, "Pergub Uji Lama")
  assert.equal(getMaintenance(new Date("2027-01-05T00:00:00"), rules), null)
  const berikutnya = getMaintenance(new Date("2028-01-01T08:00:00"), rules)
  assert.equal(berikutnya?.tahun, 2028)
  assert.equal(berikutnya?.aturanTerakhir.label, "Pergub Uji Baru")
  pass("berakhir saat Pergub baru berlaku, aktif lagi setelah Pergub itu habis")
}

// Jam perangkat keliru (sebelum Pergub pertama) atau tidak valid.
{
  assert.equal(getMaintenance(new Date("2020-01-01T00:00:00"), [lama]), null)
  assert.equal(getMaintenance(new Date("bukan tanggal"), [lama]), null)
  assert.equal(getMaintenance(new Date("2027-01-01T00:00:00"), []), null)
  pass("tanggal sebelum Pergub pertama atau tidak valid bukan maintenance")
}

// Tabel aturan nyata: maintenance dan kalkulator tidak pernah buka bersamaan.
{
  for (let hari = new Date(2026, 8, 1); hari < new Date(2027, 11, 31); hari = new Date(hari.getFullYear(), hari.getMonth(), hari.getDate() + 1)) {
    assert.equal(getMaintenance(hari) === null, resolvePergub(hari) !== null, `Hari ${hari.toDateString()}`)
  }
  pass("tabel aturan nyata: tertutup persis saat tidak ada Pergub yang berlaku")
}

assert.equal(formatTanggalPergub("2026-12-31"), "31 Desember 2026")
pass("tanggal berakhir ditulis dalam bahasa Indonesia")
