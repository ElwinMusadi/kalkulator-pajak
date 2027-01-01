/**
 * Integration test endpoint aplikasi Android: login token, cek versi, dan
 * perhitungan pajak, melalui rantai middleware → route dengan D1 (Miniflare).
 */

import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Miniflare, convertV4MiniflareOptions } from "miniflare"
import { onRequest as apiMiddleware } from "../functions/api/_middleware.ts"
import * as versionRoute from "../functions/api/app/version.ts"
import * as loginRoute from "../functions/api/auth/login.ts"
import * as logoutRoute from "../functions/api/auth/logout.ts"
import * as meRoute from "../functions/api/auth/me.ts"
import * as calculateRoute from "../functions/api/tax/calculate.ts"
import * as rulesRoute from "../functions/api/tax/rules.ts"
import { hashPassword } from "../server/auth/crypto.ts"
import { clock } from "../server/clock.ts"
import { parseTaxInput } from "../server/tax/input.ts"
import { calculateTax } from "../src/lib/tax-calculator.ts"
import type {
  AndroidRelease,
  AppLoginResponse,
  CalculateTaxRequest,
  CalculateTaxResponse,
  TaxRulesResponse,
} from "../src/types/app.ts"
import { BOBOT_MAP, type JenisKendaraan, type WarnaPlat } from "../src/types/tax.ts"

// Sama dengan server Cloudflare.
process.env.TZ = "UTC"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ORIGIN = "https://app.test"
const pass = (name: string) => console.log(`  ✓  ${name}`)

type Handler = (ctx: unknown) => Promise<Response>
type RouteModule = Partial<Record<string, Handler>>
const ROUTES: Record<string, RouteModule> = {
  "/api/app/version": versionRoute as RouteModule,
  "/api/auth/login": loginRoute as RouteModule,
  "/api/auth/logout": logoutRoute as RouteModule,
  "/api/auth/me": meRoute as RouteModule,
  "/api/tax/calculate": calculateRoute as RouteModule,
  "/api/tax/rules": rulesRoute as RouteModule,
}

let env: Record<string, unknown> = {}

function call(method: string, pathname: string, headers: Record<string, string>, body?: unknown) {
  const request = new Request(new URL(pathname, ORIGIN), {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const handler = ROUTES[pathname]?.[`onRequest${method[0]}${method.slice(1).toLowerCase()}`]
  const ctx = {
    request,
    env,
    params: {},
    data: {},
    next: async () => (handler ? handler(ctx) : new Response(null, { status: 405 })),
  }
  return (apiMiddleware as unknown as Handler)(ctx)
}

const APP = { "X-KP-Client": "android/1", "User-Agent": "Dart/3.13 (dart:io)" }
const WEB = { Origin: ORIGIN, "User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130.0" }
const bearer = (token: string) => ({ ...APP, Authorization: `Bearer ${token}` })
const cookie = (token: string) => ({ ...WEB, Cookie: `__Host-kp_session=${token}` })
const json = async <T = { message: string; code: string }>(response: Response) => (await response.json()) as T
const wita = (local: string) => Date.parse(`${local}+08:00`)

let nowValue = wita("2026-12-25T10:00:00")
clock.now = () => nowValue

const splitSql = (sql: string) =>
  sql.split("\n").map((line) => line.replace(/--.*$/, "")).join("\n").split(";").map((s) => s.trim()).filter(Boolean)

const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    compatibilityDate: "2025-01-01",
    d1Databases: ["DB"],
    script: "export default { fetch() { return new Response('') } }",
  }),
)
const original = { info: console.info, warn: console.warn, error: console.error }
const logs: string[] = []
console.info = console.warn = console.error = (line: unknown) => void logs.push(String(line))

console.log("Menjalankan app integration tests (Miniflare D1)...\n")

try {
  const db = (await mf.getD1Database("DB")) as unknown as D1Database
  env = { DB: db }
  const files = ["schema.sql", ...(await readdir(path.join(ROOT, "migrations"))).sort().map((f) => `migrations/${f}`)]
  for (const file of files) {
    const sql = await readFile(path.join(ROOT, file), "utf8")
    await db.batch(splitSql(sql).map((stmt) => db.prepare(stmt)))
  }

  const iso = new Date(nowValue).toISOString()
  const users: Record<string, { role: string; modules: string[] }> = {
    admin1: { role: "admin", modules: [] },
    lengkap: { role: "petugas", modules: ["calculator", "facility.tembak_ru", "fees.bbn_mutasi"] },
    dasar: { role: "petugas", modules: ["calculator"] },
    tanpa: { role: "petugas", modules: [] },
  }
  for (const [username, { role, modules }] of Object.entries(users)) {
    await db
      .prepare(
        `INSERT INTO users (id, username, name, role, password_hash, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(username, username, username, role, await hashPassword(`${username}-pass`, 1000), iso, iso)
      .run()
    for (const key of modules) {
      await db.prepare("INSERT INTO user_permissions (user_id, module_key) VALUES (?, ?)").bind(username, key).run()
    }
  }
  const credentials = (username: string) => ({ username, password: `${username}-pass` })
  const appLogin = async (username: string) => {
    const response = await call("POST", "/api/auth/login", APP, credentials(username))
    assert.equal(response.status, 200, `login ${username}`)
    return { response, body: await json<AppLoginResponse>(response) }
  }

  // 1. Login
  const { response, body } = await appLogin("lengkap")
  const lengkap = body.token
  {
    assert.match(lengkap, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(response.headers.get("Set-Cookie"), null)
    assert.equal(response.headers.get("Cache-Control"), "no-store")
    assert.equal(body.user.username, "lengkap")
    const session = await db
      .prepare("SELECT device_label FROM sessions WHERE user_id = 'lengkap'")
      .first<{ device_label: string }>()
    assert.equal(session?.device_label, "Aplikasi Android")
    assert.equal(logs.some((line) => line.includes(lengkap)), false, "token tidak masuk log")
    pass("Login aplikasi: token di body, tanpa cookie, perangkat tercatat Aplikasi Android")

    const web = await call("POST", "/api/auth/login", WEB, credentials("admin1"))
    assert.match(web.headers.get("Set-Cookie") ?? "", /^__Host-kp_session=/)
    assert.equal("token" in (await json<object>(web)), false)
    pass("Login web tidak berubah: cookie HttpOnly, token tidak pernah di body")

    assert.equal((await call("POST", "/api/auth/login", APP, { username: "lengkap", password: "keliru" })).status, 401)
    for (const headers of [APP, WEB]) {
      const second = await call("POST", "/api/auth/login", headers, credentials("lengkap"))
      assert.equal(second.status, 409)
      assert.equal((await json(second)).code, "SESSION_ACTIVE_ELSEWHERE")
    }
    pass("Petugas tetap satu perangkat, lintas aplikasi dan web")
  }

  // 2. Token dan cookie tidak saling menggantikan
  {
    const me = await call("GET", "/api/auth/me", bearer(lengkap))
    assert.equal((await json<AppLoginResponse>(me)).user.username, "lengkap")

    nowValue += 2 * 86_400_000
    const refreshed = await call("GET", "/api/auth/me", bearer(lengkap))
    assert.equal(refreshed.headers.get("Set-Cookie"), null, "pembaruan cookie harian tidak dikirim ke aplikasi")
    nowValue -= 2 * 86_400_000

    const denied: Array<[string, Record<string, string>]> = [
      ["tanpa token", APP],
      ["token salah format", { ...APP, Authorization: "Bearer abc" }],
      ["token tidak dikenal", bearer("x".repeat(43))],
      ["cookie pada aplikasi", { ...APP, Cookie: `__Host-kp_session=${lengkap}` }],
      ["token tanpa penanda aplikasi", { Authorization: `Bearer ${lengkap}` }],
    ]
    for (const [name, headers] of denied) {
      assert.equal((await call("GET", "/api/auth/me", headers)).status, 401, name)
    }
    pass("Token hanya berlaku untuk aplikasi, cookie hanya untuk web")

    const post = (headers: Record<string, string>) => call("POST", "/api/tax/calculate", headers, {})
    assert.equal((await post(bearer(lengkap))).status, 400, "aplikasi lolos tanpa Origin")
    for (const origin of [ORIGIN, "https://situs-lain.test"]) {
      const rejected = await post({ ...bearer(lengkap), Origin: origin })
      assert.equal((await json(rejected)).code, "CSRF_REJECTED")
    }
    const { Origin: _origin, ...noOrigin } = cookie(lengkap)
    assert.equal((await post(noOrigin)).status, 403)
    assert.equal((await post({ ...noOrigin, "X-KP-Client": "android/abc" })).status, 403)
    pass("CSRF web tetap berlaku; permintaan dari browser tidak bisa mengaku aplikasi")
  }

  // 3. Versi
  {
    for (const headers of [{}, APP, { "X-KP-Client": "android/0" }] as Record<string, string>[]) {
      const version = await call("GET", "/api/app/version", headers)
      assert.equal(version.status, 200)
      assert.equal((await json<AndroidRelease>(version)).minimumCode, 1)
    }
    const old = { ...bearer(lengkap), "X-KP-Client": "android/0" }
    for (const outdated of [
      await call("GET", "/api/auth/me", old),
      await call("POST", "/api/auth/login", old, credentials("dasar")),
    ]) {
      assert.equal(outdated.status, 426)
      assert.equal((await json(outdated)).code, "UPDATE_REQUIRED")
    }
    pass("Versi terlalu lama ditolak, tetapi tetap bisa menanyakan versi terbaru")
  }

  const calculate = (token: string, input: object) => call("POST", "/api/tax/calculate", bearer(token), input)
  const base: CalculateTaxRequest = {
    njkb: 11_500_000,
    jenisKendaraan: "SEPEDA MOTOR",
    isiSilinder: 125,
    jatuhTempoPajak: "2027-01-10",
    jatuhTempoStnk: "2028-01-10",
    tanggalBayar: "2026-12-25",
  }

  // 4. Hasil sama persis dengan web di HP berjam WITA, server berjam UTC
  {
    const bayar = ["2026-09-01", "2026-10-31", "2026-11-01", "2026-12-31"]
    const tempo = ["2021-02-28", "2025-01-04", "2025-01-05", "2026-10-31", "2026-12-31", "2027-03-31"]
    const warna: WarnaPlat[] = ["putih", "merah", "kuning"]
    const cases: Array<{ name: string; request: object; expected: object }> = []
    process.env.TZ = "Asia/Makassar"
    assert.equal(new Date().getTimezoneOffset(), -480, "zona waktu uji berganti ke WITA")
    for (const tanggalBayar of bayar)
      for (const jatuhTempoPajak of tempo)
        for (const jenisKendaraan of Object.keys(BOBOT_MAP) as JenisKendaraan[])
          for (const warnaPlat of warna) {
            const count = cases.length
            const flags = {
              isDomisiliGempa: count % 2 === 0,
              isMutasiMasuk: count % 5 === 0,
              isBayarOnline: count % 3 === 0,
              isTembakRu: count % 4 === 0,
            }
            const input = {
              njkb: 87_654_321,
              njub: count % 7 === 0 ? 5_000_000 : 0,
              jenisKendaraan,
              isiSilinder: count % 2 === 0 ? 125 : 2_500,
              warnaPlat,
              ...flags,
              biayaLayanan: { bpkb: 225_000 },
            }
            const local = (date: string, time: string) => new Date(`${date}T${time}`)
            const expected = calculateTax({
              ...input,
              bobot: BOBOT_MAP[jenisKendaraan],
              jatuhTempoPajak: local(jatuhTempoPajak, "00:00:00"),
              jatuhTempoStnk: local("2027-03-31", "00:00:00"),
              // Form web memakai waktu sekarang, termasuk jam rawan sebelum pukul 08.00.
              tanggalBayar: local(tanggalBayar, count % 2 === 0 ? "00:30:00" : "23:30:00"),
            })
            cases.push({
              name: `${tanggalBayar} ${jatuhTempoPajak} ${jenisKendaraan} ${warnaPlat}`,
              request: { ...input, jatuhTempoPajak, jatuhTempoStnk: "2027-03-31", tanggalBayar },
              expected,
            })
          }
    process.env.TZ = "UTC"
    assert.equal(new Date().getTimezoneOffset(), 0)
    // Semua kombinasi pada pembaca isian dan rumus; sebagian lewat endpoint penuh.
    for (const [i, { name, request, expected }] of cases.entries()) {
      const input = parseTaxInput(JSON.parse(JSON.stringify(request)), body.user)
      assert.ok(input.ok, name)
      assert.deepEqual(calculateTax(input.value), expected, name)
      if (i % 37 !== 0) continue
      const { result } = await json<CalculateTaxResponse>(await calculate(lengkap, request))
      assert.deepEqual(result, expected, name)
    }
    pass(`${cases.length} kombinasi: hasil server (UTC) sama persis dengan web (WITA)`)

    for (const tanggalBayar of ["2026-08-31", "2027-01-01"]) {
      const response = await calculate(lengkap, { ...base, tanggalBayar })
      assert.deepEqual([response.status, await json<CalculateTaxResponse>(response)], [200, { result: null, display: null }])
    }
    pass("Tanggal bayar di luar masa berlaku Pergub: tanpa hasil")

    const menunggak = { ...base, jatuhTempoPajak: "2023-01-10", warnaPlat: "kuning", isBayarOnline: true }
    const { result, display } = await json<CalculateTaxResponse>(await calculate(lengkap, menunggak))
    assert.ok(result && display)
    assert.equal(display.tiles.reduce((sum, tile) => sum + tile.amount, 0), result.total)
    for (const tile of display.tiles) {
      assert.equal(tile.rows.reduce((sum, row) => sum + row.value, 0), tile.amount, tile.label)
    }
    assert.deepEqual([display.isKisaran, display.tarifLabel, display.pergubLabel], [true, "0,5%", "Pergub 64/2026"])
    assert.match(display.copyText, /PKB tunggakan 3 tahun: dihapus 100%/)
    assert.match(display.copyText, /Total bayar \(kisaran\): Rp/)
    pass("Rincian siap tampil dari server, dan jumlah barisnya sama dengan total")

    const aktif = { ...base, jatuhTempoPajak: "2027-06-10", jatuhTempoStnk: "2026-12-24", warnaPlat: "kuning" }
    const notices = (await json<CalculateTaxResponse>(await calculate(lengkap, aktif))).display?.notices
    assert.deepEqual(notices?.map(({ kind }) => kind), ["pajak-aktif", "stnk-habis", "plat-kuning"])
    assert.match(notices?.[0].paragraphs.join(" ") ?? "", /10 Juni 2027.*167 hari lagi.*25 Desember 2026/)
    pass("Pemberitahuan kendaraan ikut dikirim bersama rinciannya")
  }

  // 5. Validasi
  {
    const cases: Array<[object, RegExp]> = [
      [{ njkb: 0 }, /NJKB/],
      [{ njkb: "11500000" }, /NJKB/],
      [{ njkb: 1e300 }, /NJKB/],
      [{ njub: -1 }, /NJUB/],
      [{ jenisKendaraan: "KAPAL" }, /jenis kendaraan/],
      [{ jenisKendaraan: "toString" }, /jenis kendaraan/],
      [{ bobot: -1 }, /Bobot/],
      [{ isiSilinder: null }, /Isi CC/],
      [{ isiSilinder: 12.5 }, /Isi CC/],
      [{ jatuhTempoPajak: "2026-02-31" }, /jatuh tempo pajak/],
      [{ jatuhTempoStnk: undefined }, /jatuh tempo STNK/],
      [{ tanggalBayar: "2026-12-25T10:00:00Z" }, /tanggal pembayaran/],
      [{ warnaPlat: "hijau" }, /Warna plat/],
      [{ biayaLayanan: { bpkb: -5 } }, /Biaya BPKB/],
      [{ biayaLayanan: { bpkb: 100_000_001 } }, /Biaya BPKB/],
    ]
    for (const [change, message] of cases) {
      const response = await calculate(lengkap, { ...base, ...change })
      assert.equal(response.status, 400, JSON.stringify(change))
      assert.match((await json(response)).message, message)
    }
    const minibus = await calculate(lengkap, { ...base, jenisKendaraan: "MINIBUS", isiSilinder: null, bobot: 0 })
    const { result } = await json<CalculateTaxResponse>(minibus)
    assert.equal(result?.golonganSwdkllj, "DP")
    assert.ok(result && result.pkbBerjalan > 0, "bobot 0 memakai bobot jenis")
    pass("Isian keliru ditolak dengan pesan per kolom")
  }

  // 6. Izin dan langganan
  {
    const dasar = (await appLogin("dasar")).body.token
    const tanpa = (await appLogin("tanpa")).body.token
    const input = { ...base, isTembakRu: true, biayaLayanan: { bpkb: 225_000 } }
    const totals = async (token: string) => {
      const { result } = await json<CalculateTaxResponse>(await calculate(token, input))
      return [result?.biayaTembakRu, result?.totalBiayaLayanan]
    }
    assert.deepEqual(await totals(lengkap), [150_000, 225_000])
    assert.deepEqual(await totals(dasar), [0, 0])
    assert.equal((await calculate(tanpa, input)).status, 403)
    assert.equal((await call("GET", "/api/tax/rules", bearer(tanpa))).status, 403)
    assert.equal((await call("GET", "/api/tax/rules", APP)).status, 401)
    pass("Tembak RU dan Biaya BBN hanya dihitung untuk user yang berizin")

    env.SUBSCRIPTION_START_DATE = "2026-12-01"
    await db
      .prepare("INSERT INTO user_subscriptions (user_id, first_due, created_at) VALUES ('dasar', '2026-12-20', ?)")
      .bind(iso)
      .run()
    const unpaid = await calculate(dasar, base)
    assert.deepEqual([unpaid.status, (await json(unpaid)).code], [402, "SUBSCRIPTION_REQUIRED"])
    assert.equal((await calculate(lengkap, base)).status, 200)
    delete env.SUBSCRIPTION_START_DATE
    pass("Langganan yang belum dibayar menutup perhitungan di aplikasi")
  }

  // 7. Aturan dan maintenance mengikuti tengah malam WITA
  {
    const rules = async () => json<TaxRulesResponse>(await call("GET", "/api/tax/rules", bearer(lengkap)))
    nowValue = wita("2026-12-31T23:59:00")
    const before = await rules()
    assert.deepEqual([before.today, before.maintenance], ["2026-12-31", null])
    assert.equal(before.jenisKendaraan.length, 8)
    assert.deepEqual(before.jenisKendaraan[0], { value: "SEPEDA MOTOR", bobot: 1, bergantungCc: true })
    assert.equal(before.biayaLayanan.length, 6)

    nowValue = wita("2027-01-01T00:01:00")
    const after = await rules()
    assert.deepEqual([after.today, after.maintenance?.tahun], ["2027-01-01", 2027])
    pass("Maintenance di aplikasi mulai tepat pergantian tahun WITA, bukan UTC")

    const ujiCoba = { ...base, tanggalBayar: "2027-01-01", isUjiCoba: true }
    const admin = (await appLogin("admin1")).body.token
    const hasil = await json<CalculateTaxResponse>(await calculate(admin, ujiCoba))
    assert.deepEqual([hasil.result?.pergub, hasil.result?.isUjiCoba], ["64-2026", true])
    assert.equal(hasil.display?.pergubLabel, "Pergub 64/2026 (uji coba)")
    const petugas = await json<CalculateTaxResponse>(await calculate(lengkap, ujiCoba))
    assert.deepEqual(petugas, { result: null, display: null })
    pass("Uji coba selama maintenance hanya dihitung untuk Admin")
  }

  // 8. Logout
  {
    const admin = (await appLogin("admin1")).body.token
    assert.equal((await call("POST", "/api/auth/logout", bearer(lengkap))).status, 403)
    assert.equal((await call("POST", "/api/auth/logout", bearer(admin))).status, 204)
    assert.equal((await call("GET", "/api/auth/me", bearer(admin))).status, 401)
    pass("Logout: Admin bisa, Petugas tetap lewat Admin")
  }

  console.log("\nSemua app integration tests lulus.")
} finally {
  Object.assign(console, original)
  await mf.dispose()
}
