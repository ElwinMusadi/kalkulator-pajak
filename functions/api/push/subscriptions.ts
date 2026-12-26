/**
 * POST   /api/push/subscriptions — PushSubscriptionRequest → 204
 * DELETE /api/push/subscriptions — PushUnsubscribeRequest → 204
 *
 * Langganan notifikasi perangkat milik user yang sedang masuk. Endpoint harus
 * milik push service peramban yang dikenal (lihat isAllowedPushEndpoint).
 * Aplikasi Android memakai rute yang sama dengan AppPushSubscriptionRequest.
 */

import { readAppClient } from "../../../server/app/client.ts"
import { clock, toIso } from "../../../server/clock.ts"
import {
  errorResponse,
  logEvent,
  noContent,
  readJsonObject,
  unauthenticated,
  validationError,
} from "../../../server/http.ts"
import {
  deleteOwnSubscription,
  isAllowedPushEndpoint,
  loadFcmAccount,
  loadVapidKeys,
  parseAppSubscriptionInput,
  parseSubscriptionInput,
  upsertSubscription,
} from "../../../server/push/store.ts"
import type { AppFunction } from "../../../server/types.ts"

export const onRequestPost: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated()
  const app = readAppClient(ctx.request) !== null
  if (!(await (app ? loadFcmAccount(ctx.env) : loadVapidKeys(ctx.env)))) {
    return errorResponse(503, "PUSH_NOT_CONFIGURED", "Notifikasi belum diaktifkan di server.")
  }

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const input = app ? parseAppSubscriptionInput(body.value) : parseSubscriptionInput(body.value)
  if (!input.ok) return validationError(input.message)

  await upsertSubscription(ctx.env.DB, auth, input.value, ctx.request.headers.get("User-Agent"), toIso(clock.now()))
  logEvent("info", "push_subscribed", { userId: auth.user.id })
  return noContent()
}

export const onRequestDelete: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated()

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  let endpoint = body.value.endpoint
  if (readAppClient(ctx.request)) {
    const input = parseAppSubscriptionInput(body.value)
    if (!input.ok) return validationError(input.message)
    endpoint = input.value.endpoint
  } else if (!isAllowedPushEndpoint(endpoint)) {
    return validationError("Alamat notifikasi perangkat tidak dikenali.")
  }

  await deleteOwnSubscription(ctx.env.DB, auth, endpoint as string)
  logEvent("info", "push_unsubscribed", { userId: auth.user.id })
  return noContent()
}
