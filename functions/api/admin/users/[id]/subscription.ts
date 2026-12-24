/**
 * PUT /api/admin/users/:id/subscription — UpdateSubscriptionRequest → 204.
 * Memilih atau membebaskan Petugas dari kewajiban langganan.
 */

import { firstDueFor, witaDate } from "../../../../../src/lib/billing-period.ts"
import {
  USER_NOT_FOUND_MESSAGE,
  idParam,
  requireAdmin,
} from "../../../../../server/auth/admin-route.ts"
import { getUserSummary } from "../../../../../server/auth/admin-users.ts"
import { billingStartDate } from "../../../../../server/billing/config.ts"
import { setSubscription } from "../../../../../server/billing/store.ts"
import { nowMs } from "../../../../../server/clock.ts"
import {
  errorResponse,
  logEvent,
  noContent,
  notFound,
  readJsonObject,
  validationError,
} from "../../../../../server/http.ts"
import type { AppFunction } from "../../../../../server/types.ts"

export const onRequestPut: AppFunction<"id"> = async (ctx) => {
  const admin = requireAdmin(ctx.data.auth)
  if (admin instanceof Response) return admin
  const id = idParam(ctx.params.id)
  if (!id) return notFound(USER_NOT_FOUND_MESSAGE)

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const { required } = body.value
  if (typeof required !== "boolean") return validationError("Pilihan wajib langganan tidak valid.")

  const startDate = billingStartDate(ctx.env)
  if (!startDate) {
    return errorResponse(503, "BILLING_UNAVAILABLE", "Langganan belum diaktifkan di server.")
  }
  const user = await getUserSummary(ctx.env.DB, id)
  if (!user) return notFound(USER_NOT_FOUND_MESSAGE)
  if (required && user.role === "admin") {
    return validationError("Admin tidak dikenai langganan.")
  }

  await setSubscription(
    ctx.env.DB,
    admin,
    id,
    required ? { required, firstDue: firstDueFor(witaDate(nowMs()), startDate) } : { required },
  )
  logEvent("info", "admin_subscription_updated", {
    actorUserId: admin.user.id,
    targetUserId: id,
    required,
  })
  return noContent()
}
