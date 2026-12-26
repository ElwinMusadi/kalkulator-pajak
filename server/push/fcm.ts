/**
 * Pengiriman notifikasi ke aplikasi Android lewat Firebase Cloud Messaging
 * (HTTP v1) tanpa dependensi. Server menandatangani JWT akun layanan (RS256),
 * menukarnya dengan token akses Google, lalu mengirim satu pesan per perangkat.
 */

import { logEvent } from "../http.ts"
import { base64UrlEncode, PUSH_TTL_SECONDS, type PushOutcome } from "./web-push.ts"

/** Alamat tetap; `token_uri` di berkas akun layanan sengaja tidak dipakai. */
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
const TOKEN_LIFETIME_SECONDS = 3600
/** Token akses diganti sebelum benar-benar habis. */
const TOKEN_MARGIN_SECONDS = 300

const encoder = new TextEncoder()

export interface FcmAccount {
  projectId: string
  clientEmail: string
  privateKey: CryptoKey
}

/** Akun layanan dari berkas JSON Firebase; null bila isinya tidak lengkap atau rusak. */
export async function importFcmAccount(json: string): Promise<FcmAccount | null> {
  try {
    const { project_id, client_email, private_key } = JSON.parse(json) as Record<string, unknown>
    if (typeof project_id !== "string" || !/^[a-z0-9-]{4,40}$/.test(project_id)) return null
    if (typeof client_email !== "string" || !client_email || typeof private_key !== "string") return null
    const der = atob(private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s/g, ""))
    const privateKey = await crypto.subtle.importKey(
      "pkcs8",
      Uint8Array.from(der, (char) => char.charCodeAt(0)),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    )
    return { projectId: project_id, clientEmail: client_email, privateKey }
  } catch {
    return null
  }
}

async function signedAssertion(account: FcmAccount, nowSeconds: number): Promise<string> {
  const part = (value: object) => base64UrlEncode(encoder.encode(JSON.stringify(value)))
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: account.clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_LIFETIME_SECONDS,
  })}`
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", account.privateKey, encoder.encode(unsigned))
  return `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`
}

let cached: { account: FcmAccount; token: string; expiresAt: number } | null = null

/** Token akses Google, dipakai ulang selama proses server yang sama masih hidup; null bila ditolak. */
export async function fcmAccessToken(
  account: FcmAccount,
  nowSeconds: number,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (cached?.account === account && nowSeconds < cached.expiresAt) return cached.token
  let status: number | null = null
  try {
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await signedAssertion(account, nowSeconds),
      }),
    })
    status = response.status
    const body = (await response.json()) as { access_token?: unknown }
    if (response.ok && typeof body.access_token === "string") {
      const expiresAt = nowSeconds + TOKEN_LIFETIME_SECONDS - TOKEN_MARGIN_SECONDS
      cached = { account, token: body.access_token, expiresAt }
      return body.access_token
    }
  } catch {
    // Google tidak terjangkau atau jawabannya bukan JSON: dicatat di bawah.
  }
  logEvent("error", "fcm_auth_failed", { status })
  return null
}

interface FcmError {
  error?: { status?: string; details?: Array<{ errorCode?: string }> }
}

/**
 * Mengirim pesan `data` ke satu perangkat. Aplikasi sendiri yang menampilkan
 * notifikasinya (Notifications.kt), jadi tetap muncul saat aplikasi terbuka.
 */
export async function sendFcm(
  deviceToken: string,
  data: Record<string, string>,
  account: FcmAccount,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const response = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: { token: deviceToken, data, android: { priority: "HIGH", ttl: `${PUSH_TTL_SECONDS}s` } },
      }),
    })
    if (response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { kind: "sent" }
    }
    const { error } = (await response.json().catch(() => ({}))) as FcmError
    const code = error?.details?.find((detail) => detail.errorCode)?.errorCode ?? error?.status ?? null
    // Status HTTP saja tidak cukup: 403/404 juga berarti proyek atau izin yang
    // salah pasang, dan itu tidak boleh menghapus semua perangkat.
    if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return { kind: "gone", status: response.status }
    logEvent("warn", "fcm_send_failed", { status: response.status, code })
    return { kind: "failed", status: response.status }
  } catch {
    return { kind: "failed", status: null }
  }
}
