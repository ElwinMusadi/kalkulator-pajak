/**
 * Logika notifikasi di peramban: dukungan Web Push per perangkat, decode
 * kunci VAPID, penanda pengumuman belum dibaca, dan izin wajib.
 */

import assert from "node:assert/strict"
import {
  base64UrlToBytes,
  detectPushAvailability,
  disablePush,
  hasUnread,
  notificationGate,
  subscribePush,
  type PushEnvironment,
} from "../src/lib/push.ts"

function pass(name: string) {
  console.log(`  ✓  ${name}`)
}

const UA = {
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1",
  ipadOs: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0",
}

function full(overrides: Partial<PushEnvironment>): PushEnvironment {
  return {
    userAgent: UA.android,
    maxTouchPoints: 5,
    platform: "Linux armv8l",
    standalone: false,
    hasServiceWorker: true,
    hasPushManager: true,
    hasNotification: true,
    ...overrides,
  }
}

// 1. Dukungan per perangkat
{
  assert.equal(detectPushAvailability(full({})), "supported", "Android Chrome di peramban")
  assert.equal(detectPushAvailability(full({ standalone: true })), "supported", "Android terpasang")
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.windowsEdge, maxTouchPoints: 0, platform: "Win32" })),
    "supported",
    "Edge desktop",
  )
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.iphoneSafari, platform: "iPhone", hasPushManager: false })),
    "ios-needs-install",
    "iPhone Safari belum di Layar Utama",
  )
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.iphoneChrome, platform: "iPhone" })),
    "ios-other-browser",
    "iPhone Chrome",
  )
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.iphoneSafari, platform: "iPhone", standalone: true })),
    "supported",
    "iPhone terpasang iOS 16.4+",
  )
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.iphoneSafari, platform: "iPhone", standalone: true, hasPushManager: false })),
    "unsupported",
    "iPhone terpasang < iOS 16.4",
  )
  assert.equal(
    detectPushAvailability(full({ userAgent: UA.ipadOs, platform: "MacIntel", maxTouchPoints: 5 })),
    "ios-needs-install",
    "iPadOS mengaku Macintosh",
  )
  for (const missing of ["hasServiceWorker", "hasPushManager", "hasNotification"] as const) {
    assert.equal(detectPushAvailability(full({ [missing]: false })), "unsupported", missing)
  }
  pass("Dukungan: Android/desktop didukung; iPhone/iPad hanya terpasang di Layar Utama (Safari); API hilang → tidak didukung")
}

// 2. Kunci VAPID base64url → byte untuk applicationServerKey
{
  assert.deepEqual([...base64UrlToBytes("-_-_")], [0xfb, 0xff, 0xbf])
  assert.deepEqual([...base64UrlToBytes("AQ")], [1])
  assert.equal(
    base64UrlToBytes("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4").length,
    65,
  )
  pass("base64UrlToBytes: kunci publik 65 byte")
}

// 3. Penanda belum dibaca
{
  assert.equal(hasUnread(undefined, null), false, "tanpa pengumuman")
  assert.equal(hasUnread("2026-11-04T08:00:00.000Z", null), true, "belum pernah dibuka")
  assert.equal(hasUnread("2026-11-04T08:00:00.000Z", "2026-11-04T08:00:00.000Z"), false, "sudah dibaca")
  assert.equal(hasUnread("2026-11-04T09:00:00.000Z", "2026-11-04T08:00:00.000Z"), true, "ada yang lebih baru")
  assert.equal(hasUnread("2026-11-03T09:00:00.000Z", "2026-11-04T08:00:00.000Z"), false, "lebih lama")
  pass("Belum dibaca: hanya bila pengumuman terbaru lebih baru dari yang terakhir dibuka")
}

// 4. Izin wajib: hanya izin yang menahan aplikasi
{
  const base = {
    serverEnabled: true as boolean | null,
    availability: "supported" as const,
    permission: "default" as NotificationPermission,
  }
  assert.equal(notificationGate(base), "ask", "izin belum pernah diminta")
  assert.equal(notificationGate({ ...base, permission: "denied" }), "blocked", "hanya lewat pengaturan")
  assert.equal(notificationGate({ ...base, permission: "granted" }), "open", "sudah diizinkan")
  assert.equal(notificationGate({ ...base, serverEnabled: null }), "checking", "tidak berkedip sebelum server menjawab")
  assert.equal(
    notificationGate({ ...base, serverEnabled: null, permission: "granted" }),
    "open",
    "yang sudah mengizinkan tidak menunggu server",
  )
  assert.equal(notificationGate({ ...base, serverEnabled: false }), "open", "server tanpa kunci push")
  assert.equal(notificationGate({ ...base, availability: "unsupported", permission: null }), "open", "tidak didukung")
  pass("Izin wajib: menahan sampai diizinkan; server mati atau peramban tanpa dukungan tetap lewat")
}

// Mengaktifkan dan mematikan: peramban dan server bisa berhasil sendiri-sendiri.
{
  const KEY = "BAAA"
  let serverOk = true
  let browserOk = true
  let subscribed = false
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/uji",
    options: { applicationServerKey: base64UrlToBytes(KEY).buffer },
    toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => {
      if (browserOk) subscribed = false
      return browserOk
    },
  }
  const pushManager = {
    getSubscription: async () => (subscribed ? subscription : null),
    subscribe: async () => {
      subscribed = true
      return subscription
    },
  }
  const globals = {
    navigator: {
      serviceWorker: { getRegistration: async () => ({ pushManager }), ready: Promise.resolve({ pushManager }) },
    },
    fetch: async () => new Response(null, { status: serverOk ? 204 : 503 }),
  }
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }

  serverOk = false
  await assert.rejects(subscribePush(KEY), "server menolak: tidak boleh dianggap aktif")
  assert.equal(subscribed, true, "langganan peramban tetap ada untuk dicoba lagi")
  serverOk = true
  assert.equal(await subscribePush(KEY), true, "coba lagi berhasil")

  subscribed = false
  const { subscribe } = pushManager
  pushManager.subscribe = () => new Promise(() => {})
  assert.equal(await subscribePush(KEY, 20), false, "layanan push diam: berhenti menunggu, bisa dicoba lagi")
  pushManager.subscribe = subscribe
  assert.equal(await subscribePush(KEY, 20), true)

  serverOk = false
  await disablePush()
  assert.equal(subscribed, false, "server gagal, tetapi peramban sudah berhenti: dianggap mati")

  subscribed = true
  browserOk = false
  await assert.rejects(disablePush(), "keduanya gagal: notifikasi masih bisa sampai")
  serverOk = true
  await disablePush()
  pass("aktif hanya bila server mendaftar; mati bila salah satu berhasil")
}

console.log("\nSemua push client tests: PASS ✓\n")
