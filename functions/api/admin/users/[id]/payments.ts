/**
 * GET  /api/admin/users/:id/payments — AdminPaymentsResponse (riwayat lunas)
 * POST /api/admin/users/:id/payments — MarkPaidRequest → 204. Menambah satu bulan
 * masa aktif tanpa QRIS, untuk user yang belum membayar atau hampir habis.
 */

import { formatActiveUntil } from "../../../../../src/lib/billing-period.ts"
import type { AdminPaymentsResponse } from "../../../../../src/types/billing.ts"
import {
  USER_NOT_FOUND_MESSAGE,
  idParam,
  requireAdmin,
} from "../../../../../server/auth/admin-route.ts"
import { getUserSummary } from "../../../../../server/auth/admin-users.ts"
import { billingStartDate, isSandbox } from "../../../../../server/billing/config.ts"
import { billingScope, resolveUserBilling } from "../../../../../server/billing/service.ts"
import { listPayments, markPaidManually } from "../../../../../server/billing/store.ts"
import {
  errorResponse,
  jsonResponse,
  logEvent,
  noContent,
  notFound,
  readJsonObject,
  validationError,
} from "../../../../../server/http.ts"
import type { AppFunction } from "../../../../../server/types.ts"

export const onRequestGet: AppFunction<"id"> = async (ctx) => {
  const admin = requireAdmin(ctx.data.auth)
  if (admin instanceof Response) return admin
  const id = idParam(ctx.params.id)
  if (!id) return notFound(USER_NOT_FOUND_MESSAGE)
  const payload: AdminPaymentsResponse = {
    payments: billingStartDate(ctx.env)
      ? await listPayments(ctx.env.DB, id, isSandbox(ctx.env))
      : [],
  }
  return jsonResponse(payload)
}

export const onRequestPost: AppFunction<"id"> = async (ctx) => {
  const admin = requireAdmin(ctx.data.auth)
  if (admin instanceof Response) return admin
  const id = idParam(ctx.params.id)
  if (!id) return notFound(USER_NOT_FOUND_MESSAGE)

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const { dueOn } = body.value
  if (typeof dueOn !== "string") return validationError("Tanggal tagihan tidak valid.")

  const user = await getUserSummary(ctx.env.DB, id)
  if (!user) return notFound(USER_NOT_FOUND_MESSAGE)
  const billing = await resolveUserBilling(ctx.env, user)
  if (!billing) return validationError("User ini tidak wajib langganan.")
  if (billing.state === "paid") {
    return errorResponse(
      409,
      "ALREADY_PAID",
      `User ini masih aktif sampai ${formatActiveUntil(billing.dueOn)}.`,
    )
  }
  if (!(await markPaidManually(ctx.env.DB, admin, user, dueOn, billingScope(ctx.env)))) {
    return errorResponse(
      409,
      "BILLING_NOT_DUE",
      "Masa aktif user ini baru saja berubah. Muat ulang daftar user lalu periksa lagi.",
    )
  }
  logEvent("info", "admin_payment_marked", { actorUserId: admin.user.id, targetUserId: id })
  return noContent()
}
