/**
 * Aturan langganan di server: status tagihan user, dan penyelarasan satu
 * pembayaran dengan status resminya di Midtrans.
 */

import { BILLING_AMOUNT, witaDate, type BillingResolution } from "../../src/lib/billing-period.ts"
import type { AdminUserSummary, AdminUsersResponse, AuthUser } from "../../src/types/auth.ts"
import type { BillingStatus, QrisPayment } from "../../src/types/billing.ts"
import { nowMs, toIso } from "../clock.ts"
import { errorResponse, logEvent } from "../http.ts"
import type { Env } from "../types.ts"
import { billingStartDate, isSandbox, type MidtransConfig } from "./config.ts"
import { createQrisTransaction, getTransactionStatus } from "./midtrans.ts"
import {
  claimStatusCheck,
  expirePayment,
  findPendingPayment,
  insertQrisPayment,
  loadSubscriptions,
  loadUserBilling,
  settlePayment,
  type BillingScope,
  type PaymentRow,
} from "./store.ts"

/** Bawaan Midtrans hanya 15 menit; 60 menit memberi waktu membayar dari HP lain. */
const QR_EXPIRY_MINUTES = 60
/** QR lama dipakai ulang bila sisa waktunya masih cukup untuk membayar. */
const QR_REUSE_MIN_MS = 3 * 60_000
const STATUS_CHECK_INTERVAL_MS = 10_000

export function billingScope(env: Env): BillingScope {
  return { startDate: billingStartDate(env), sandbox: isSandbox(env) }
}

/** Admin tidak pernah ditagih; null juga berarti user tidak wajib langganan. */
export async function resolveUserBilling(
  env: Env,
  user: Pick<AuthUser, "id" | "role">,
): Promise<BillingResolution | null> {
  const scope = billingScope(env)
  if (!scope.startDate || user.role === "admin") return null
  const { required, state, dueOn, startsOn } = await loadUserBilling(env.DB, user.id, scope)
  return required ? { state, dueOn, startsOn } : null
}

/**
 * Status untuk frontend dan pemblokiran. Bila tabelnya gagal dibaca, aplikasi
 * tetap terbuka: gangguan penagihan tidak boleh menghentikan pelayanan.
 */
export async function billingStatus(
  env: Env,
  user: Pick<AuthUser, "id" | "role">,
): Promise<BillingStatus | null> {
  try {
    const billing = await resolveUserBilling(env, user)
    if (!billing || billing.state === "upcoming") return null
    return {
      state: billing.state,
      dueOn: billing.dueOn,
      startsOn: billing.startsOn,
      amount: BILLING_AMOUNT,
      sandbox: isSandbox(env),
    }
  } catch (err) {
    logEvent("error", "billing_status_failed", { errorType: typeof err })
    return null
  }
}

/** Respons 402 selama tagihan user belum dibayar; null = boleh dilanjutkan. */
export async function paymentRequired(
  env: Env,
  user: Pick<AuthUser, "id" | "role">,
): Promise<Response | null> {
  if ((await billingStatus(env, user))?.state !== "due") return null
  return errorResponse(
    402,
    "SUBSCRIPTION_REQUIRED",
    "Langganan aplikasi belum dibayar. Selesaikan pembayaran untuk melanjutkan.",
  )
}

/** Menambahkan status langganan ke daftar user halaman Kelola User. */
export async function withSubscriptions(
  env: Env,
  users: AdminUserSummary[],
): Promise<AdminUsersResponse> {
  const scope = billingScope(env)
  if (!scope.startDate) return { users, billingEnabled: false }
  try {
    const subscriptions = await loadSubscriptions(env.DB, scope)
    return {
      users: users.map((user) => ({
        ...user,
        subscription: user.role === "admin" ? null : (subscriptions.get(user.id) ?? null),
      })),
      billingEnabled: true,
    }
  } catch (err) {
    logEvent("error", "billing_list_failed", { errorType: typeof err })
    return { users, billingEnabled: false }
  }
}

/**
 * Menyamakan pembayaran dengan status di Midtrans. `true` bila uangnya masuk.
 * Melempar MidtransError bila Midtrans tidak dapat dihubungi.
 */
async function syncPayment(
  env: Env,
  config: MidtransConfig,
  payment: PaymentRow,
): Promise<boolean> {
  const status = await getTransactionStatus(config, payment.order_id)
  if (status.outcome === "closed") await expirePayment(env.DB, payment.id)
  if (status.outcome !== "paid") return false
  if (status.amount !== payment.amount) {
    logEvent("error", "billing_amount_mismatch", { paymentId: payment.id })
    return false
  }
  const endsOn = await settlePayment(env.DB, payment, billingScope(env))
  if (endsOn) {
    logEvent("info", "billing_payment_paid", {
      paymentId: payment.id,
      userId: payment.user_id,
      endsOn,
    })
  }
  return true
}

/** Cek status ke Midtrans, dibatasi per pembayaran agar tidak membanjirinya. */
export async function checkPayment(
  env: Env,
  config: MidtransConfig,
  payment: PaymentRow,
  minIntervalMs = STATUS_CHECK_INTERVAL_MS,
): Promise<boolean> {
  if (payment.status === "paid") return true
  if (!(await claimStatusCheck(env.DB, payment.id, minIntervalMs))) return false
  return syncPayment(env, config, payment)
}

/**
 * QRIS untuk satu bulan berikutnya. QR yang masih berlaku dipakai ulang. QR lama
 * yang sudah lewat dicek dulu ke Midtrans, supaya user yang ternyata sudah
 * membayar tidak diminta membayar dua kali; hasilnya null bila memang sudah lunas.
 */
export async function requestQris(
  env: Env,
  config: MidtransConfig,
  user: Pick<AuthUser, "id" | "username">,
  origin: string,
): Promise<QrisPayment | null> {
  const now = nowMs()
  const pending = await findPendingPayment(env.DB, user.id, config.sandbox)
  if (pending) {
    const remainingMs = Date.parse(pending.expires_at ?? "") - now
    if (pending.qr_string && remainingMs >= QR_REUSE_MIN_MS) {
      return {
        orderId: pending.order_id,
        qrString: pending.qr_string,
        amount: pending.amount,
        remainingMs,
      }
    }
    if (await checkPayment(env, config, pending)) return null
    await expirePayment(env.DB, pending.id)
  }

  const orderId = `KP-${witaDate(now).replaceAll("-", "")}-${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`
  const qrString = await createQrisTransaction(config, {
    orderId,
    amount: BILLING_AMOUNT,
    description: "Langganan Kalkulator Pajak 1 bulan",
    notificationUrl: `${origin}/api/billing/midtrans/notification`,
    expiryMinutes: QR_EXPIRY_MINUTES,
  })
  // Dihitung dari sebelum permintaan dikirim agar tidak melebihi batas Midtrans.
  const expiresAtMs = now + QR_EXPIRY_MINUTES * 60_000
  await insertQrisPayment(env.DB, {
    orderId,
    userId: user.id,
    username: user.username,
    amount: BILLING_AMOUNT,
    sandbox: config.sandbox,
    qrString,
    expiresAt: toIso(expiresAtMs),
  })
  return {
    orderId,
    qrString,
    amount: BILLING_AMOUNT,
    remainingMs: expiresAtMs - nowMs(),
  }
}
