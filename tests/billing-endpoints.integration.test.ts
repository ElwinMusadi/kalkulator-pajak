/**
 * Integration test langganan: D1 nyata (Miniflare), rantai middleware → route,
 * dan Midtrans tiruan yang memeriksa kunci serta isi permintaan.
 */

import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Miniflare, convertV4MiniflareOptions } from "miniflare"
import { onRequest as apiMiddleware } from "../functions/api/_middleware.ts"
import * as adminPaymentsRoute from "../functions/api/admin/users/[id]/payments.ts"
import * as adminSubscriptionRoute from "../functions/api/admin/users/[id]/subscription.ts"
import * as adminUserRoute from "../functions/api/admin/users/[id]/index.ts"
import * as adminUsersRoute from "../functions/api/admin/users/index.ts"
import * as loginRoute from "../functions/api/auth/login.ts"
import * as meRoute from "../functions/api/auth/me.ts"
import * as checkRoute from "../functions/api/billing/check.ts"
import * as notificationRoute from "../functions/api/billing/midtrans/notification.ts"
import * as qrisRoute from "../functions/api/billing/qris.ts"
import * as njkbRoute from "../functions/api/njkb/[nopol].ts"
import { hashPassword } from "../server/auth/crypto.ts"
import { clock } from "../server/clock.ts"
import type { AdminUsersResponse, AuthMeResponse } from "../src/types/auth.ts"
import type {
  AdminPaymentsResponse,
  CheckPaymentResponse,
  CreateQrisResponse,
  QrisPayment,
} from "../src/types/billing.ts"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ORIGIN = "https://app.test"
const SANDBOX_KEY = "kunci-sandbox-uji"
const PRODUCTION_KEY = "kunci-production-uji"

const pass = (name: string) => console.log(`  ✓  ${name}`)

type Handler = (ctx: unknown) => Promise<Response>
type RouteModule = Partial<Record<string, Handler>>

const ROUTES: Array<{ pattern: RegExp; keys: string[]; module: RouteModule }> = [
  { pattern: /^\/api\/auth\/login$/, keys: [], module: loginRoute as RouteModule },
  { pattern: /^\/api\/auth\/me$/, keys: [], module: meRoute as RouteModule },
  { pattern: /^\/api\/billing\/qris$/, keys: [], module: qrisRoute as RouteModule },
  { pattern: /^\/api\/billing\/check$/, keys: [], module: checkRoute as RouteModule },
  { pattern: /^\/api\/billing\/midtrans\/notification$/, keys: [], module: notificationRoute as RouteModule },
  { pattern: /^\/api\/njkb\/([^/]+)$/, keys: ["nopol"], module: njkbRoute as RouteModule },
  { pattern: /^\/api\/admin\/users$/, keys: [], module: adminUsersRoute as RouteModule },
  { pattern: /^\/api\/admin\/users\/([^/]+)$/, keys: ["id"], module: adminUserRoute as RouteModule },
  { pattern: /^\/api\/admin\/users\/([^/]+)\/subscription$/, keys: ["id"], module: adminSubscriptionRoute as RouteModule },
  { pattern: /^\/api\/admin\/users\/([^/]+)\/payments$/, keys: ["id"], module: adminPaymentsRoute as RouteModule },
]

let env: Record<string, unknown> = {}

async function dispatch(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  const route = ROUTES.find((r) => r.pattern.test(pathname))
  const match = route ? pathname.match(route.pattern) : null
  const params: Record<string, string> = {}
  route?.keys.forEach((key, i) => (params[key] = decodeURIComponent(match?.[i + 1] ?? "")))
  const name = `onRequest${request.method[0]}${request.method.slice(1).toLowerCase()}`
  const handler = route?.module[name]
  const ctx = {
    request,
    env,
    params,
    data: {} as Record<string, unknown>,
    functionPath: pathname,
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
    next: async () => (handler ? handler(ctx) : new Response(null, { status: 405 })),
  }
  return (apiMiddleware as unknown as Handler)(ctx)
}

function api(
  method: string,
  pathname: string,
  options: { body?: unknown; token?: string; origin?: string } = {},
): Promise<Response> {
  const headers = new Headers({ "User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130.0" })
  if (options.token) headers.set("Cookie", `__Host-kp_session=${options.token}`)
  if (method !== "GET") headers.set("Origin", options.origin ?? ORIGIN)
  if (options.body !== undefined) headers.set("Content-Type", "application/json")
  return dispatch(
    new Request(new URL(pathname, ORIGIN), {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  )
}

const json = async <T = Record<string, unknown>>(response: Response) => (await response.json()) as T
const wita = (local: string) => Date.parse(`${local}+08:00`)

function splitSql(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((stmt) => stmt.trim())
    .filter(Boolean)
}

let nowValue = wita("2027-01-20T10:00:00")
clock.now = () => nowValue

/* ── Midtrans tiruan ── */

interface FakeOrder {
  key: string
  amount: number
  status: string
  fraud: string
}
const orders = new Map<string, FakeOrder>()
const midtrans = {
  charges: 0,
  checks: 0,
  hosts: [] as string[],
  down: false,
  /** Kode penolakan charge, dikirim dengan HTTP 200 seperti Midtrans. */
  rejectCode: "",
  lastCharge: {} as Record<string, unknown>,
  notificationUrl: "" as string | null,
}
const settle = (orderId: string) => void (orders.get(orderId)!.status = "settlement")
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (!url.hostname.endsWith("midtrans.com")) return originalFetch(input, init)
  midtrans.hosts.push(url.hostname)
  if (midtrans.down) throw new TypeError("fetch failed")
  const headers = new Headers(init?.headers)
  const key = url.hostname === "api.sandbox.midtrans.com" ? SANDBOX_KEY : PRODUCTION_KEY
  if (headers.get("Authorization") !== `Basic ${Buffer.from(`${key}:`).toString("base64")}`) {
    return Response.json({ status_code: "401", status_message: "Unknown Merchant server_key/id" }, { status: 401 })
  }
  if (url.pathname === "/v2/charge") {
    midtrans.charges += 1
    const body = JSON.parse(String(init?.body))
    midtrans.lastCharge = body
    midtrans.notificationUrl = headers.get("X-Override-Notification")
    if (midtrans.rejectCode) return Response.json({ status_code: midtrans.rejectCode, status_message: "ditolak" })
    const { order_id: orderId, gross_amount: amount } = body.transaction_details
    if (orders.has(orderId)) return Response.json({ status_code: "406" })
    const items = body.item_details as Array<{ price: number; quantity: number; name: string }>
    assert.equal(items.reduce((sum, item) => sum + item.price * item.quantity, 0), amount)
    assert.ok(items.every((item) => item.name.length <= 50), "batas nama barang Midtrans")
    orders.set(orderId, { key, amount, status: "pending", fraud: "accept" })
    return Response.json({
      status_code: "201",
      status_message: "QRIS transaction is created",
      order_id: orderId,
      gross_amount: `${amount}.00`,
      payment_type: body.payment_type,
      transaction_status: "pending",
      fraud_status: "accept",
      qr_string: `00020101-${orderId}`,
      acquirer: "gopay",
    })
  }
  midtrans.checks += 1
  const orderId = decodeURIComponent(url.pathname.match(/^\/v2\/([^/]+)\/status$/)?.[1] ?? "")
  const order = orders.get(orderId)
  if (!order || order.key !== key) {
    return Response.json({ status_code: "404", status_message: "Transaction doesn't exist." }, { status: 404 })
  }
  return Response.json({
    status_code: order.status === "expire" ? "407" : order.status === "pending" ? "201" : "200",
    order_id: orderId,
    gross_amount: `${order.amount}.00`,
    transaction_status: order.status,
    fraud_status: order.fraud,
  })
}

/** Notifikasi tanpa Origin maupun cookie, seperti server Midtrans. */
const notify = (orderId: unknown, status = "settlement") =>
  dispatch(
    new Request(`${ORIGIN}/api/billing/midtrans/notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Veritrans" },
      body: JSON.stringify({
        order_id: orderId,
        transaction_status: status,
        status_code: "200",
        gross_amount: "25000.00",
        fraud_status: "accept",
        signature_key: "0".repeat(128),
      }),
    }),
  )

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

console.log("Menjalankan billing integration tests (Miniflare D1)...\n")

try {
  const db = (await mf.getD1Database("DB")) as unknown as D1Database
  env = { DB: db }

  const migrations = (await readdir(path.join(ROOT, "migrations"))).sort()
  const run = async (file: string) => {
    const sql = await readFile(path.join(ROOT, file), "utf8")
    await db.batch(splitSql(sql).map((stmt) => db.prepare(stmt)))
  }
  await run("schema.sql")
  for (const file of migrations.filter((name) => name < "0006")) await run(`migrations/${file}`)

  const id = (n: number) => `10000000-0000-4000-8000-00000000000${n}`
  const users = [
    { id: id(1), username: "admin1", role: "admin" },
    { id: id(2), username: "wajib", role: "petugas" },
    { id: id(3), username: "bebas", role: "petugas" },
    { id: id(4), username: "tunai", role: "petugas" },
  ]
  const iso = new Date(nowValue).toISOString()
  for (const u of users) {
    await db
      .prepare(
        `INSERT INTO users (id, username, name, role, password_hash, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(u.id, u.username, u.username.toUpperCase(), u.role, await hashPassword(`${u.username}-pass`, 1000), iso, iso)
      .run()
    for (const key of ["calculator", "vehicle_lookup.api"]) {
      await db.prepare("INSERT INTO user_permissions (user_id, module_key) VALUES (?, ?)").bind(u.id, key).run()
    }
  }
  const login = async (username: string) => {
    const response = await api("POST", "/api/auth/login", { body: { username, password: `${username}-pass` } })
    assert.equal(response.status, 200, `login ${username}`)
    const body = await json<AuthMeResponse>(response)
    const token = (response.headers.get("Set-Cookie") ?? "").match(/__Host-kp_session=([^;]+)/)?.[1]
    assert.ok(token)
    return { token, billing: body.billing }
  }
  const wajib = (await login("wajib")).token
  const bebas = (await login("bebas")).token
  const tunai = (await login("tunai")).token
  let admin = (await login("admin1")).token

  const billingOf = async (token: string) =>
    (await json<AuthMeResponse>(await api("GET", "/api/auth/me", { token }))).billing
  const stateOf = async (token: string) => {
    const billing = await billingOf(token)
    return billing && `${billing.state} ${billing.dueOn}`
  }
  /** Lookup tanpa sumber data terpasang: 402 = terkunci, selain itu lolos pagar. */
  const lookupLocked = async (token: string) => {
    const response = await api("GET", "/api/njkb/DH1234AB", { token })
    return response.status === 402
  }
  const requestQris = (token: string) => api("POST", "/api/billing/qris", { token })
  const qris = async (token: string): Promise<QrisPayment> => {
    const response = await requestQris(token)
    assert.equal(response.status, 200)
    const { payment } = await json<CreateQrisResponse>(response)
    assert.ok(payment)
    return payment
  }
  const rows = async (userId: string) =>
    (
      await db
        .prepare("SELECT order_id, status, starts_on, ends_on FROM subscription_payments WHERE user_id = ? ORDER BY rowid")
        .bind(userId)
        .all<{ order_id: string; status: string; starts_on: string | null; ends_on: string | null }>()
    ).results
  /** Masa aktif yang sudah dibayar, dari yang paling awal. */
  const coverage = async (userId: string) =>
    (await rows(userId))
      .filter((r) => r.status === "paid")
      .map((r) => `${r.starts_on} ${r.ends_on}`)
      .sort()

  // 1. Sakelar mati: tabel 0006 belum ada pun aplikasi berjalan seperti biasa.
  {
    assert.equal(await billingOf(wajib), null)
    assert.equal(await lookupLocked(wajib), false)
    const list = await json<AdminUsersResponse>(await api("GET", "/api/admin/users", { token: admin }))
    assert.equal(list.billingEnabled, false)
    assert.equal("subscription" in list.users[0], false)
    assert.equal((await requestQris(wajib)).status, 409)
    assert.equal(
      (await api("PUT", `/api/admin/users/${id(2)}/subscription`, { token: admin, body: { required: true } })).status,
      503,
    )
    env.SUBSCRIPTION_START_DATE = "2027-02"
    assert.equal(await billingOf(wajib), null, "nilai keliru = nonaktif")
    pass("Tanpa SUBSCRIPTION_START_DATE semuanya nonaktif, bahkan sebelum migrasi 0006")

    env.SUBSCRIPTION_START_DATE = "2027-02-05"
    logs.length = 0
    assert.equal(await billingOf(wajib), null)
    assert.equal(await lookupLocked(wajib), false)
    assert.equal(logs.some((line) => line.includes("billing_status_failed")), true)
    pass("Sakelar menyala tetapi tabel belum ada: aplikasi tetap terbuka dan galatnya tercatat")
  }

  for (let i = 0; i < 2; i += 1) await run("migrations/0006_subscriptions.sql")
  env.MIDTRANS_SERVER_KEY_SANDBOX = SANDBOX_KEY

  // 2. Admin memilih user wajib langganan
  {
    const put = (token: string, userId: string, required: unknown) =>
      api("PUT", `/api/admin/users/${userId}/subscription`, { token, body: { required } })
    assert.equal((await put(wajib, id(2), false)).status, 403, "petugas tidak boleh")
    assert.equal((await put(admin, id(1), true)).status, 400, "admin tidak dikenai")
    assert.equal((await put(admin, id(2), "ya")).status, 400)
    assert.equal((await put(admin, id(9), true)).status, 404)
    for (const target of [id(2), id(2), id(4)]) assert.equal((await put(admin, target, true)).status, 204)

    const list = await json<AdminUsersResponse>(await api("GET", "/api/admin/users", { token: admin }))
    const sub = Object.fromEntries(list.users.map((u) => [u.username, u.subscription]))
    assert.equal(list.billingEnabled, true)
    assert.deepEqual(sub, {
      admin1: null,
      bebas: null,
      wajib: { state: "upcoming", dueOn: "2027-02-05", startsOn: "2027-02-05" },
      tunai: { state: "upcoming", dueOn: "2027-02-05", startsOn: "2027-02-05" },
    })
    const audits = await db.prepare("SELECT target_user_id FROM audit_events WHERE action = 'user.subscription'").all()
    assert.equal(audits.results.length, 2, "mengaktifkan ulang tidak menambah audit")
    pass("Hanya Admin yang dapat memilih user; admin tidak pernah ditagih; perubahan diaudit")
  }

  // 3. Januari bebas, 1–4 Februari pengingat, 5 Februari terkunci
  {
    assert.equal(await billingOf(wajib), null)
    assert.equal((await requestQris(wajib)).status, 409)
    nowValue = wita("2027-02-01T00:00:00")
    assert.equal(await stateOf(wajib), "reminder 2027-02-05")
    assert.equal(await lookupLocked(wajib), false)
    nowValue = wita("2027-02-04T23:59:59")
    assert.equal(await lookupLocked(wajib), false)
    nowValue = wita("2027-02-05T00:00:00")
    assert.equal(await stateOf(wajib), "due 2027-02-05")
    const blocked = await api("GET", "/api/njkb/DH1234AB", { token: wajib })
    assert.equal(blocked.status, 402)
    assert.equal((await json(blocked)).code, "SUBSCRIPTION_REQUIRED")
    assert.equal(await billingOf(bebas), null)
    assert.equal(await lookupLocked(bebas), false)
    admin = (await login("admin1")).token
    assert.equal(await billingOf(admin), null)
    assert.equal(await lookupLocked(admin), false)
    pass("Terkunci tepat 5 Februari 00.00 WITA, hanya untuk user yang dipilih")
  }

  // 4. Membuat QRIS
  let order: QrisPayment
  {
    assert.equal((await api("POST", "/api/billing/qris")).status, 401)
    assert.equal((await api("POST", "/api/billing/qris", { token: wajib, origin: "https://lain.test" })).status, 403)
    logs.length = 0
    midtrans.rejectCode = "402"
    const failed = await requestQris(wajib)
    assert.equal(failed.status, 502, "HTTP 200 dengan status_code 402 tetap gagal")
    assert.equal((await json(failed)).code, "BILLING_UNAVAILABLE")
    assert.equal(logs.some((line) => line.includes("billing_qris_failed") && line.includes("402")), true)
    assert.equal((await rows(id(2))).length, 0, "kegagalan tidak meninggalkan baris")
    midtrans.rejectCode = ""

    order = await qris(wajib)
    assert.equal(order.amount, 25000)
    assert.equal(order.remainingMs, 60 * 60_000)
    assert.match(order.orderId, /^KP-20270205-[0-9a-f]{16}$/)
    assert.equal(order.qrString, `00020101-${order.orderId}`)
    assert.equal(midtrans.hosts.every((host) => host === "api.sandbox.midtrans.com"), true)
    assert.equal(midtrans.notificationUrl, `${ORIGIN}/api/billing/midtrans/notification`)
    assert.equal(midtrans.lastCharge.payment_type, "qris")
    assert.deepEqual(midtrans.lastCharge.custom_expiry, { expiry_duration: 60, unit: "minute" })
    assert.equal(/wajib/i.test(JSON.stringify(midtrans.lastCharge)), false, "identitas user tidak dikirim")

    const before = midtrans.charges
    nowValue += 30 * 60_000
    assert.deepEqual(
      await qris(wajib),
      { ...order, remainingMs: 30 * 60_000 },
      "QR yang masih berlaku dipakai ulang",
    )
    assert.equal(midtrans.charges, before)
    pass("QRIS Rp25.000 dibuat di sandbox, dipakai ulang selama berlaku, tanpa identitas user")
  }

  // 5. Notifikasi palsu atau tidak lengkap tidak membuka aplikasi
  {
    const before = midtrans.checks
    assert.equal((await notify(order.orderId, "pending")).status, 200)
    assert.equal((await notify(order.orderId, "expire")).status, 200)
    assert.equal((await notify(12345)).status, 400)
    assert.equal((await notify("KP-202702-tidakada")).status, 404)
    assert.equal(midtrans.checks, before, "tidak perlu bertanya ke Midtrans")

    assert.equal((await notify(order.orderId)).status, 503, "mengaku lunas, Midtrans menyatakan belum")
    assert.equal((await notify(order.orderId)).status, 503)
    assert.equal(midtrans.checks, before + 1, "notifikasi palsu beruntun dibatasi")

    const fake = orders.get(order.orderId)!
    const rejected = async (change: Partial<FakeOrder>, reason: string) => {
      const saved = { ...fake }
      Object.assign(fake, change)
      nowValue += 3_000
      assert.equal((await notify(order.orderId)).status, 503, reason)
      Object.assign(fake, saved)
    }
    await rejected({ status: "settlement", amount: 1000 }, "nominal berbeda")
    await rejected({ status: "settlement", fraud: "deny" }, "ditolak pemeriksaan fraud")
    midtrans.down = true
    await rejected({ status: "settlement" }, "Midtrans mati: minta kirim ulang")
    midtrans.down = false
    env.MIDTRANS_SERVER_KEY_SANDBOX = "kunci-salah"
    await rejected({ status: "settlement" }, "kunci ditolak Midtrans")
    env.MIDTRANS_SERVER_KEY_SANDBOX = SANDBOX_KEY
    assert.equal(await lookupLocked(wajib), true)
    assert.equal((await rows(id(2)))[0].status, "pending")
    pass("Notifikasi palsu, nominal berbeda, atau belum dikonfirmasi Midtrans tidak membuka aplikasi")
  }

  // 6. Notifikasi sah melunasi satu kali
  {
    settle(order.orderId)
    nowValue += 3_000
    const replies = await Promise.all([notify(order.orderId), notify(order.orderId)])
    assert.ok(replies.some((r) => r.status === 200))
    assert.equal((await notify(order.orderId)).status, 200, "kiriman ulang dijawab selesai")
    assert.deepEqual((await rows(id(2))).map((r) => r.status), ["paid"])
    assert.equal(await stateOf(wajib), "paid 2027-03-05")
    assert.deepEqual(await coverage(id(2)), ["2027-02-05 2027-03-04"])
    assert.equal(await lookupLocked(wajib), false)
    assert.deepEqual(await json(await requestQris(wajib)), { payment: null })
    const again = await api("POST", "/api/billing/check", { token: wajib, body: { orderId: order.orderId } })
    assert.deepEqual(await json<CheckPaymentResponse>(again), { paid: true })
    pass("Notifikasi sah membuka aplikasi; kiriman ganda tidak mengubah apa pun")
  }

  // 7. Terkunci 5 Maret, baru membayar 20 Maret; notifikasi hilang ditangani tombol cek
  {
    nowValue = wita("2027-03-04T23:59:00")
    assert.equal(await stateOf(wajib), "reminder 2027-03-05")
    assert.equal(await lookupLocked(wajib), false)
    nowValue = wita("2027-03-05T00:00:00")
    assert.equal(await lookupLocked(wajib), true)
    nowValue = wita("2027-03-20T10:00:00")
    assert.equal((await billingOf(wajib))?.startsOn, "2027-03-20")

    const maret = await qris(wajib)
    const check = (token: string, orderId = maret.orderId) =>
      api("POST", "/api/billing/check", { token, body: { orderId } })
    assert.equal((await check(bebas)).status, 404, "pembayaran orang lain tidak terlihat")
    assert.equal((await check(wajib, "x".repeat(51))).status, 400)
    const before = midtrans.checks
    assert.deepEqual(await json(await check(wajib)), { paid: false })
    assert.deepEqual(await json(await check(wajib)), { paid: false })
    assert.equal(midtrans.checks, before + 1, "cek beruntun dibatasi")
    settle(maret.orderId)
    nowValue += 11_000
    midtrans.down = true
    assert.equal((await check(wajib)).status, 502)
    midtrans.down = false
    nowValue += 11_000
    assert.deepEqual(await json(await check(wajib)), { paid: true })
    assert.equal(await lookupLocked(wajib), false)
    assert.deepEqual((await coverage(id(2))).at(-1), "2027-03-20 2027-04-19")
    pass("Bayar tanggal 20 aktif sebulan penuh sampai tanggal 19")
    pass("Tombol cek membuka aplikasi saat notifikasi hilang, dan dibatasi 10 detik")
  }

  // 8. Bayar lebih awal; QR lama ternyata sudah dibayar: tidak dibuatkan QR kedua
  {
    nowValue = wita("2027-04-10T10:00:00")
    assert.equal(await stateOf(wajib), "paid 2027-04-20")
    nowValue = wita("2027-04-16T10:00:00")
    assert.equal(await stateOf(wajib), "reminder 2027-04-20")
    const lama = await qris(wajib)
    nowValue += 2 * 60 * 60_000
    midtrans.down = true
    assert.equal((await requestQris(wajib)).status, 502, "tidak membuat QR baru selama QR lama belum pasti")
    midtrans.down = false
    nowValue += 11_000
    settle(lama.orderId)
    const before = midtrans.charges
    assert.deepEqual(await json(await requestQris(wajib)), { payment: null })
    assert.equal(midtrans.charges, before)
    assert.equal(await stateOf(wajib), "paid 2027-05-20")
    assert.deepEqual((await coverage(id(2))).at(-1), "2027-04-20 2027-05-19")
    pass("Bayar lebih awal disambung dari masa aktif lama")
    pass("QR lama dicek dulu, sehingga user yang sudah membayar tidak ditagih dua kali")
  }

  // 9. QR lama kedaluwarsa atau tidak dikenal Midtrans: QR baru tetap terbit
  {
    nowValue = wita("2027-04-10T10:00:00")
    const pertama = await qris(tunai)
    orders.get(pertama.orderId)!.status = "expire"
    nowValue += 61 * 60_000
    const kedua = await qris(tunai)
    assert.notEqual(kedua.orderId, pertama.orderId)
    orders.delete(kedua.orderId)
    nowValue += 61 * 60_000
    const ketiga = await qris(tunai)
    assert.notEqual(ketiga.orderId, kedua.orderId)
    assert.deepEqual((await rows(id(4))).map((r) => r.status), ["expired", "expired", "pending"])
    pass("QR kedaluwarsa atau dari akun Midtrans lain diganti QR baru, user tidak macet")
  }

  // 10. Dua QR sama-sama dibayar dan dikonfirmasi bersamaan → dua bulan
  {
    nowValue = wita("2027-06-10T10:00:00")
    const a = await qris(wajib)
    nowValue += 2 * 60 * 60_000
    const b = await qris(wajib)
    assert.notEqual(a.orderId, b.orderId)
    settle(a.orderId)
    settle(b.orderId)
    nowValue += 3_000
    const replies = await Promise.all([notify(a.orderId), notify(b.orderId)])
    assert.deepEqual(replies.map((r) => r.status), [200, 200], "uang dari QR kedaluwarsa tetap dicatat")
    assert.deepEqual((await coverage(id(2))).slice(-2), ["2027-06-10 2027-07-09", "2027-07-10 2027-08-09"])
    assert.equal(await stateOf(wajib), "paid 2027-08-10")
    const history = await json<AdminPaymentsResponse>(
      await api("GET", `/api/admin/users/${id(2)}/payments`, { token: (admin = (await login("admin1")).token) }),
    )
    assert.deepEqual(
      history.payments.map((p) => p.endsOn),
      ["2027-08-09", "2027-07-09", "2027-05-19", "2027-04-19", "2027-03-04"],
    )
    assert.ok(history.payments.every((p) => p.method === "qris" && orders.has(p.orderId) && p.paidAt))
    pass("Pembayaran ganda menambah satu bulan lagi, juga bila masuk bersamaan")
  }

  // 11. Tandai lunas oleh Admin
  {
    const mark = (token: string, dueOn: unknown, target = id(4)) =>
      api("POST", `/api/admin/users/${target}/payments`, { token, body: { dueOn } })
    assert.equal(await lookupLocked(tunai), true)
    assert.equal((await mark(tunai, "2027-02-05")).status, 403)
    assert.equal((await mark(admin, undefined)).status, 400)
    assert.equal((await mark(admin, "2027-03-05")).status, 409, "tanggal yang dilihat Admin sudah usang")
    assert.equal((await mark(admin, "2027-02-05", id(3))).status, 400, "tidak wajib langganan")
    assert.equal((await mark(admin, "2027-08-10", id(2))).status, 409, "masih aktif")
    const both = await Promise.all([mark(admin, "2027-02-05"), mark(admin, "2027-02-05")])
    assert.deepEqual(both.map((r) => r.status).sort(), [204, 409])
    assert.equal((await mark(admin, "2027-02-05")).status, 409)
    assert.equal(await lookupLocked(tunai), false)
    const history = await json<AdminPaymentsResponse>(await api("GET", `/api/admin/users/${id(4)}/payments`, { token: admin }))
    assert.deepEqual(
      history.payments.map((p) => [p.startsOn, p.endsOn, p.method, p.amount, p.confirmedByName]),
      [["2027-06-10", "2027-07-09", "manual", 25000, "ADMIN1"]],
    )
    const audits = await db.prepare("SELECT metadata FROM audit_events WHERE action = 'payment.manual'").all()
    assert.equal(audits.results.length, 1, "percobaan yang gagal tidak diaudit")
    pass("Tandai lunas menambah tepat satu bulan walau diklik ganda, dan tercatat di audit")
  }

  // 12. Pindah ke production: pembayaran sandbox tidak berlaku
  {
    assert.equal(await stateOf(wajib), "paid 2027-08-10")
    env.MIDTRANS_SERVER_KEY = PRODUCTION_KEY
    assert.equal(await stateOf(wajib), "due 2027-02-05")
    assert.equal(await stateOf(tunai), "paid 2027-07-10", "pelunasan manual tetap berlaku")
    midtrans.hosts.length = 0
    const asli = await qris(wajib)
    assert.deepEqual([...new Set(midtrans.hosts)], ["api.midtrans.com"])
    assert.equal((await billingOf(wajib))?.sandbox, false)
    settle(asli.orderId)
    assert.equal((await notify(asli.orderId)).status, 200)
    assert.equal(await stateOf(wajib), "paid 2027-07-10")
    pass("Kunci production memakai server production dan mengabaikan pembayaran sandbox")
  }

  // 13. User yang dipilih di tengah bulan punya 4 hari
  {
    const choose = (userId: string, required: boolean) =>
      api("PUT", `/api/admin/users/${userId}/subscription`, { token: admin, body: { required } })
    nowValue = wita("2027-07-20T10:00:00")
    admin = (await login("admin1")).token
    assert.equal((await choose(id(3), true)).status, 204)
    assert.equal(await stateOf(bebas), "reminder 2027-07-24")
    nowValue = wita("2027-07-23T23:59:59")
    assert.equal(await lookupLocked(bebas), false)
    nowValue = wita("2027-07-24T00:00:00")
    assert.equal(await lookupLocked(bebas), true)
    pass("User yang dipilih di tengah bulan punya 4 hari sebelum terkunci")

    // 14. Kewajiban dicabut saat QR masih berlaku, lalu QR itu tetap dibayar
    admin = (await login("admin1")).token
    const terlanjur = await qris(bebas)
    assert.equal((await choose(id(3), false)).status, 204)
    assert.equal(await billingOf(bebas), null)
    settle(terlanjur.orderId)
    assert.equal((await notify(terlanjur.orderId)).status, 200)
    assert.deepEqual(await coverage(id(3)), ["2027-07-24 2027-08-23"])
    assert.equal((await choose(id(3), true)).status, 204)
    assert.equal(await stateOf(bebas), "paid 2027-08-24")
    pass("Uang yang masuk setelah kewajiban dicabut tetap tercatat dan berlaku bila dipilih lagi")

    // 15. Menghapus user
    assert.equal(await lookupLocked(wajib), true)
    const before = (await rows(id(2))).length
    assert.equal((await api("DELETE", `/api/admin/users/${id(2)}`, { token: admin })).status, 204)
    const left = await db.prepare("SELECT COUNT(*) AS n FROM user_subscriptions WHERE user_id = ?").bind(id(2)).first<{ n: number }>()
    assert.equal(left?.n, 0)
    assert.equal((await rows(id(2))).length, before, "riwayat uang tetap ada")
    pass("Riwayat pembayaran tetap ada setelah user dihapus")
  }

  console.log("\n✅ Semua billing integration tests lulus")
} finally {
  Object.assign(console, original)
  globalThis.fetch = originalFetch
  await mf.dispose()
}
