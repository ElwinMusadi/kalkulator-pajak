/**
 * POST /api/billing/midtrans/notification — webhook Midtrans (JSON, tanpa sesi).
 *
 * Isi notifikasi hanya dipakai sebagai isyarat; pelunasan selalu berdasarkan
 * status yang ditanyakan langsung ke Midtrans, seperti library resminya. Karena
 * itu `signature_key` tidak diperiksa dan notifikasi palsu tidak berpengaruh.
 *
 * 503 membuat Midtrans mengirim ulang (4 kali: 2, 10, 30, lalu 90 menit).
 */

import { midtransConfig } from "../../../../server/billing/config.ts"
import { MidtransError, isPaidStatus } from "../../../../server/billing/midtrans.ts"
import { checkPayment } from "../../../../server/billing/service.ts"
import { findPaymentByOrder } from "../../../../server/billing/store.ts"
import { logEvent, readJsonObject } from "../../../../server/http.ts"
import type { AppFunction } from "../../../../server/types.ts"

/** Mencegah notifikasi palsu beruntun membanjiri Midtrans dengan cek status. */
const MIN_CHECK_INTERVAL_MS = 2_000

const reply = (status: number, message: string) => new Response(message, { status })

export const onRequestPost: AppFunction = async (ctx) => {
  const config = midtransConfig(ctx.env)
  if (!config) return reply(503, "Not configured")

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const orderId = body.value.order_id
  if (typeof orderId !== "string") return reply(400, "Bad parameter")
  // `pending` dan `expire` tidak perlu tindakan: masa berlaku QR dihitung sendiri.
  if (!isPaidStatus(body.value.transaction_status)) return reply(200, "OK")

  const payment = await findPaymentByOrder(ctx.env.DB, orderId, config.sandbox)
  if (!payment) {
    logEvent("error", "billing_notification_unknown_order")
    return reply(404, "Unknown order")
  }

  try {
    if (await checkPayment(ctx.env, config, payment, MIN_CHECK_INTERVAL_MS)) {
      return reply(200, "OK")
    }
    logEvent("warn", "billing_notification_unconfirmed", { paymentId: payment.id })
  } catch (err) {
    if (!(err instanceof MidtransError)) throw err
    logEvent("warn", "billing_notification_check_failed", {
      reason: err.reason,
      status: err.status,
    })
  }
  return reply(503, "Not confirmed yet")
}
