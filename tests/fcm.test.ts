/**
 * Firebase Cloud Messaging: akun layanan, JWT RS256 dan token akses Google,
 * isi pesan, serta arti setiap jawaban Firebase bagi langganan perangkat.
 */

import assert from "node:assert/strict"
import { createVerify, generateKeyPairSync } from "node:crypto"
import { fcmAccessToken, importFcmAccount, sendFcm } from "../server/push/fcm.ts"

function pass(name: string) {
  console.log(`  ✓  ${name}`)
}

const silenced = { warn: console.warn, error: console.error }
const logs: string[] = []
console.warn = (line: string) => logs.push(line)
console.error = (line: string) => logs.push(line)

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})
const berkas = {
  type: "service_account",
  project_id: "kalkulator-uji",
  client_email: "firebase-adminsdk@kalkulator-uji.iam.gserviceaccount.com",
  private_key: privateKey,
  token_uri: "https://jahat.example/token",
}
const NOW = Date.parse("2026-12-26T08:00:00Z") / 1000

const reply = (status: number, body: unknown, calls: Array<{ url: string; init?: RequestInit }> = []): typeof fetch =>
  (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status })
  }) as typeof fetch
const putus = (async () => {
  throw new TypeError("network")
}) as typeof fetch

console.log("Menjalankan Firebase Cloud Messaging tests...\n")

const account = await importFcmAccount(JSON.stringify(berkas, null, 2))
assert.ok(account)

{
  assert.equal(account.projectId, "kalkulator-uji")
  for (const [label, json] of [
    ["bukan JSON", "{"],
    ["null", "null"],
    ["tanpa kunci", JSON.stringify({ ...berkas, private_key: undefined })],
    ["kunci rusak", JSON.stringify({ ...berkas, private_key: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----" })],
    ["tanpa email", JSON.stringify({ ...berkas, client_email: "" })],
    ["proyek aneh", JSON.stringify({ ...berkas, project_id: "../lain" })],
  ]) {
    assert.equal(await importFcmAccount(json), null, label)
  }
  pass("Akun layanan: berkas JSON utuh diterima, yang rusak atau tidak lengkap ditolak")
}

{
  assert.equal(await fcmAccessToken(account, NOW, reply(400, { error: "invalid_grant" })), null)
  assert.equal(await fcmAccessToken(account, NOW, reply(502, "<html>")), null)
  assert.equal(await fcmAccessToken(account, NOW, putus), null)
  assert.deepEqual(
    logs.splice(0).map((line) => JSON.parse(line)),
    [400, 502, null].map((status) => ({ event: "fcm_auth_failed", status })),
  )

  const calls: Array<{ url: string; init?: RequestInit }> = []
  const google = reply(200, { access_token: "ya29.uji", expires_in: 3599 }, calls)
  assert.equal(await fcmAccessToken(account, NOW, google), "ya29.uji", "kegagalan sebelumnya tidak ikut tersimpan")
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token", "token_uri di berkas diabaikan")
  const form = calls[0].init?.body as URLSearchParams
  assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer")
  const [header, claims, signature] = (form.get("assertion") ?? "").split(".")
  const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString())
  assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" })
  assert.deepEqual(decode(claims), {
    iss: berkas.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: NOW,
    exp: NOW + 3600,
  })
  const verify = createVerify("RSA-SHA256").update(`${header}.${claims}`)
  assert.ok(verify.verify(publicKey, Buffer.from(signature, "base64url")), "tanda tangan sah")

  await fcmAccessToken(account, NOW + 3299, google)
  assert.equal(calls.length, 1, "dipakai ulang")
  await fcmAccessToken(account, NOW + 3300, google)
  assert.equal(calls.length, 2, "diganti lima menit sebelum habis")
  const lain = await importFcmAccount(JSON.stringify(berkas))
  assert.ok(lain)
  await fcmAccessToken(lain, NOW + 3301, google)
  assert.equal(calls.length, 3, "akun lain tidak memakai token akun ini")
  pass("Token akses: JWT RS256 sah ke alamat Google tetap, dipakai ulang, kegagalan dicatat")
}

{
  const data = { title: "Judul", body: "Isi\nbaris dua", tag: "pengumuman-1" }
  const calls: Array<{ url: string; init?: RequestInit }> = []
  assert.deepEqual(await sendFcm("tok:en", data, account, "ya29.uji", reply(200, { name: "x" }, calls)), { kind: "sent" })
  assert.equal(calls[0].url, "https://fcm.googleapis.com/v1/projects/kalkulator-uji/messages:send")
  assert.equal(new Headers(calls[0].init?.headers).get("Authorization"), "Bearer ya29.uji")
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    message: { token: "tok:en", data, android: { priority: "HIGH", ttl: "86400s" } },
  })

  const galat = (status: string, errorCode?: string) => ({
    error: { status, details: [{ "@type": "lain" }, ...(errorCode ? [{ errorCode }] : [])] },
  })
  const kirim = (status: number, body: unknown) => sendFcm("tok:en", data, account, "ya29.uji", reply(status, body))
  assert.deepEqual(await kirim(404, galat("NOT_FOUND", "UNREGISTERED")), { kind: "gone", status: 404 })
  assert.deepEqual(await kirim(403, galat("PERMISSION_DENIED", "SENDER_ID_MISMATCH")), { kind: "gone", status: 403 })
  // Salah pasang di server tidak boleh menghapus perangkat siapa pun.
  assert.deepEqual(await kirim(404, galat("NOT_FOUND")), { kind: "failed", status: 404 })
  assert.deepEqual(await kirim(403, galat("PERMISSION_DENIED")), { kind: "failed", status: 403 })
  assert.deepEqual(await kirim(401, galat("UNAUTHENTICATED", "THIRD_PARTY_AUTH_ERROR")), { kind: "failed", status: 401 })
  assert.deepEqual(await kirim(429, galat("RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED")), { kind: "failed", status: 429 })
  assert.deepEqual(await kirim(503, "<html>"), { kind: "failed", status: 503 })
  assert.deepEqual(await sendFcm("tok:en", data, account, "ya29.uji", putus), { kind: "failed", status: null })
  assert.ok(logs.length === 5 && !logs.join().includes("tok:en"), "catatan tidak memuat token perangkat")
  pass("Kirim: pesan data prioritas tinggi; hanya perangkat yang benar-benar tidak terdaftar yang dibuang")
}

Object.assign(console, silenced)
console.log("\nSemua Firebase Cloud Messaging tests: PASS ✓\n")
