/**
 * src/lib/push.ts — notifikasi Web Push dan pengumuman di sisi peramban.
 *
 * Langganan dibuat lewat service worker PWA (public/sw-push.js menampilkan
 * notifikasinya). iPhone/iPad hanya mendukung Web Push untuk aplikasi yang
 * dipasang ke Layar Utama (iOS/iPadOS 16.4+).
 */

import type {
  AnnouncementSendResponse,
  AnnouncementsResponse,
  CreateAnnouncementRequest,
  PushConfigResponse,
  PushSubscriptionRequest,
} from "@/types/push"
import { apiRequest } from "./http"
import { detectInstallPlatform } from "./pwa-install"

// ---------------------------------------------------------------------------
// API

export const pushApi = {
  config(signal?: AbortSignal): Promise<PushConfigResponse> {
    return apiRequest<PushConfigResponse>("/api/push/config", { signal })
  },
  subscribe(body: PushSubscriptionRequest): Promise<void> {
    return apiRequest<void>("/api/push/subscriptions", { method: "POST", body })
  },
  unsubscribe(endpoint: string): Promise<void> {
    return apiRequest<void>("/api/push/subscriptions", { method: "DELETE", body: { endpoint } })
  },
  announcements(signal?: AbortSignal): Promise<AnnouncementsResponse> {
    return apiRequest<AnnouncementsResponse>("/api/announcements", { signal })
  },
  createAnnouncement(body: CreateAnnouncementRequest): Promise<AnnouncementSendResponse> {
    return apiRequest<AnnouncementSendResponse>("/api/admin/announcements", { method: "POST", body })
  },
  continueAnnouncement(id: string, after: string): Promise<AnnouncementSendResponse> {
    return apiRequest<AnnouncementSendResponse>(
      `/api/admin/announcements/${encodeURIComponent(id)}/send`,
      { method: "POST", body: { after } },
    )
  },
  deleteAnnouncement(id: string): Promise<void> {
    return apiRequest<void>(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: "DELETE" })
  },
}

// ---------------------------------------------------------------------------
// Dukungan perangkat

export type PushAvailability =
  /** Notifikasi bisa diaktifkan di perangkat ini. */
  | "supported"
  /** iPhone/iPad di Safari: pasang ke Layar Utama dulu, lalu buka dari ikonnya. */
  | "ios-needs-install"
  /** iPhone/iPad di Chrome/Firefox/lainnya: hanya lewat Safari + Layar Utama. */
  | "ios-other-browser"
  /** Peramban atau versi sistem tidak mendukung Web Push. */
  | "unsupported"

export interface PushEnvironment {
  userAgent: string
  maxTouchPoints: number
  platform: string
  /** Berjalan sebagai aplikasi terpasang (display-mode standalone). */
  standalone: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
}

export function detectPushAvailability(env: PushEnvironment): PushAvailability {
  const platform = detectInstallPlatform(env.userAgent, env.maxTouchPoints, env.platform)
  const isIos = platform === "ios-safari" || platform === "ios-other"
  if (isIos && !env.standalone) {
    return platform === "ios-safari" ? "ios-needs-install" : "ios-other-browser"
  }
  // iOS terpasang tetapi < 16.4 tidak punya PushManager → unsupported.
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "supported" : "unsupported"
}

export function currentPushEnvironment(): PushEnvironment {
  const nav = navigator as Navigator & { standalone?: boolean }
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    platform: nav.platform ?? "",
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true || nav.standalone === true,
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
  }
}

export type NotificationGate = "open" | "checking" | "ask" | "blocked"

/**
 * Izin notifikasi wajib sebelum aplikasi dipakai (permintaan pemilik, sama
 * dengan aplikasi Android). Hanya izinnya yang ditahan, bukan pendaftaran ke
 * server: jaringan yang memblokir push tidak boleh mengunci petugas. Peramban
 * yang tidak mendukung notifikasi dan server tanpa kunci push juga lewat.
 * iPhone/iPad di luar Layar Utama sudah ditahan lebih dulu oleh AppGate.
 */
export function notificationGate(input: {
  /** null selama konfigurasi server belum dimuat. */
  serverEnabled: boolean | null
  availability: PushAvailability
  permission: NotificationPermission | null
}): NotificationGate {
  if (input.availability !== "supported" || input.permission === "granted") return "open"
  if (input.serverEnabled === null) return "checking"
  if (!input.serverEnabled) return "open"
  return input.permission === "denied" ? "blocked" : "ask"
}

// ---------------------------------------------------------------------------
// Langganan perangkat ini

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false
  const view = new Uint8Array(a)
  return view.every((byte, i) => byte === b[i])
}

/** Pemasangan pertama: worker baru aktif beberapa detik setelah halaman tampil. */
const SERVICE_WORKER_WAIT_MS = 10_000
/** Peramban bisa menunggu tanpa akhir bila jaringan memblokir layanan push-nya. */
const PUSH_SERVICE_WAIT_MS = 20_000

/** Null bila belum selesai setelah `ms`. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([promise, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Service worker PWA; null di mode dev (`npm run dev`) atau peramban tanpa SW. */
async function pwaRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

export async function getDeviceSubscription(): Promise<PushSubscription | null> {
  const registration = await pwaRegistration()
  return registration ? registration.pushManager.getSubscription() : null
}

function toRequest(subscription: PushSubscription): PushSubscriptionRequest {
  const json = subscription.toJSON()
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  }
}

/**
 * Berlangganan dengan kunci VAPID server lalu mendaftarkannya atas nama user
 * yang masuk; izinnya harus sudah ada. Diulang setiap aplikasi dibuka, karena
 * perangkat bisa berpindah user. Langganan dengan kunci server lama diganti.
 * False bila service worker atau layanan push peramban tidak menjawab.
 */
export async function subscribePush(
  publicKey: string,
  pushServiceWaitMs = PUSH_SERVICE_WAIT_MS,
): Promise<boolean> {
  const registration = await within(navigator.serviceWorker.ready, SERVICE_WORKER_WAIT_MS)
  if (!registration) return false

  const serverKey = base64UrlToBytes(publicKey)
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && !sameKey(subscription.options.applicationServerKey, serverKey)) {
    await subscription.unsubscribe().catch(() => false)
    subscription = null
  }
  subscription ??= await within(
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: serverKey,
    }),
    pushServiceWaitMs,
  )
  if (!subscription) return false
  await pushApi.subscribe(toRequest(subscription))
  return true
}

/**
 * Mematikan notifikasi di perangkat ini (server dan peramban). Salah satu yang
 * berhasil sudah cukup: tanpa keduanya notifikasi tidak lagi sampai, dan server
 * membuang alamat yang mati pada pengiriman berikutnya.
 */
export async function disablePush(): Promise<void> {
  const subscription = await getDeviceSubscription()
  if (!subscription) return
  try {
    await pushApi.unsubscribe(subscription.endpoint)
  } catch (error) {
    if (!(await subscription.unsubscribe().catch(() => false))) throw error
    return
  }
  await subscription.unsubscribe().catch(() => false)
}

// ---------------------------------------------------------------------------
// Pengumuman yang sudah dibaca (per user, per perangkat)

const SEEN_KEY_PREFIX = "kp:pengumuman-dibaca:"

export function readLastSeen(userId: string): string | null {
  try {
    return localStorage.getItem(SEEN_KEY_PREFIX + userId)
  } catch {
    return null
  }
}

export function writeLastSeen(userId: string, createdAt: string): void {
  try {
    localStorage.setItem(SEEN_KEY_PREFIX + userId, createdAt)
  } catch {
    // Penyimpanan tidak tersedia (mode privat): penanda belum dibaca saja yang hilang.
  }
}

/** Ada pengumuman yang lebih baru dari yang terakhir dibuka. */
export function hasUnread(latestCreatedAt: string | undefined, lastSeen: string | null): boolean {
  return Boolean(latestCreatedAt) && (lastSeen === null || latestCreatedAt! > lastSeen)
}
