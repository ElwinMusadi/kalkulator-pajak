/**
 * POST /api/billing/check — CheckPaymentRequest → CheckPaymentResponse.
 * Dipakai tombol "Saya sudah bayar" bila notifikasi Midtrans terlambat.
 */

import type { CheckPaymentResponse } from "../../../src/types/billing.ts"
import { buildClearSessionCookie } from "../../../server/auth/cookies.ts"
import { isSandbox, midtransConfig } from "../../../server/billing/config.ts"
import { MidtransError } from "../../../server/billing/midtrans.ts"
import { checkPayment } from "../../../server/billing/service.ts"
import { findPaymentByOrder } from "../../../server/billing/store.ts"
import {
  errorResponse,
  jsonResponse,
  logEvent,
  notFound,
  readJsonObject,
  unauthenticated,
  validationError,
} from "../../../server/http.ts"
import type { AppFunction } from "../../../server/types.ts"

const UNAVAILABLE_MESSAGE =
  "Status pembayaran belum bisa dicek. Bila saldo sudah terpotong, tunggu sebentar lalu cek lagi."

export const onRequestPost: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated({ "Set-Cookie": buildClearSessionCookie() })

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const { orderId } = body.value
  if (typeof orderId !== "string" || orderId.length > 50) {
    return validationError("Nomor pembayaran tidak valid.")
  }

  const payment = await findPaymentByOrder(ctx.env.DB, orderId, isSandbox(ctx.env))
  if (!payment || payment.user_id !== auth.user.id) {
    return notFound("Pembayaran tidak ditemukan.")
  }

  const reply = (paid: boolean) => {
    const payload: CheckPaymentResponse = { paid }
    return jsonResponse(payload)
  }
  if (payment.status === "paid") return reply(true)

  const config = midtransConfig(ctx.env)
  if (!config) return errorResponse(503, "BILLING_UNAVAILABLE", UNAVAILABLE_MESSAGE)
  try {
    return reply(await checkPayment(ctx.env, config, payment))
  } catch (err) {
    if (!(err instanceof MidtransError)) throw err
    logEvent("warn", "billing_check_failed", { reason: err.reason, status: err.status })
    return errorResponse(502, "BILLING_UNAVAILABLE", UNAVAILABLE_MESSAGE)
  }
}
