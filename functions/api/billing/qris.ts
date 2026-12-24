/**
 * POST /api/billing/qris → CreateQrisResponse. Membuat (atau memakai ulang)
 * QRIS satu bulan langganan untuk user yang login.
 */

import type { CreateQrisResponse } from "../../../src/types/billing.ts"
import { buildClearSessionCookie } from "../../../server/auth/cookies.ts"
import { midtransConfig } from "../../../server/billing/config.ts"
import { MidtransError } from "../../../server/billing/midtrans.ts"
import { requestQris, resolveUserBilling } from "../../../server/billing/service.ts"
import { errorResponse, jsonResponse, logEvent, unauthenticated } from "../../../server/http.ts"
import type { AppFunction } from "../../../server/types.ts"

const UNAVAILABLE_MESSAGE =
  "Kode QRIS belum bisa dibuat karena layanan pembayaran sedang terganggu. Coba lagi beberapa menit, atau hubungi Admin."

export const onRequestPost: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated({ "Set-Cookie": buildClearSessionCookie() })

  const billing = await resolveUserBilling(ctx.env, auth.user)
  if (billing?.state === "paid") {
    const payload: CreateQrisResponse = { payment: null }
    return jsonResponse(payload)
  }
  if (billing?.state !== "due" && billing?.state !== "reminder") {
    return errorResponse(409, "BILLING_NOT_DUE", "Tidak ada tagihan yang perlu dibayar.")
  }

  const config = midtransConfig(ctx.env)
  if (!config) {
    logEvent("error", "billing_not_configured")
    return errorResponse(503, "BILLING_UNAVAILABLE", UNAVAILABLE_MESSAGE)
  }

  try {
    const payload: CreateQrisResponse = {
      payment: await requestQris(ctx.env, config, auth.user, new URL(ctx.request.url).origin),
    }
    return jsonResponse(payload)
  } catch (err) {
    if (!(err instanceof MidtransError)) throw err
    logEvent("error", "billing_qris_failed", { reason: err.reason, status: err.status })
    return errorResponse(502, "BILLING_UNAVAILABLE", UNAVAILABLE_MESSAGE)
  }
}
