/**
 * POST /api/tax/calculate — CalculateTaxRequest → CalculateTaxResponse.
 *
 * Rumusnya modul yang sama dengan web (src/lib/tax-calculator.ts), sehingga
 * Pergub baru langsung berlaku di semua aplikasi Android tanpa memasang ulang.
 */

import { hasModules } from "../../../server/auth/permissions.ts"
import { paymentRequired } from "../../../server/billing/service.ts"
import {
  forbidden,
  jsonResponse,
  readJsonObject,
  unauthenticated,
  validationError,
} from "../../../server/http.ts"
import { parseTaxInput } from "../../../server/tax/input.ts"
import type { AppFunction } from "../../../server/types.ts"
import { resolvePergub } from "../../../src/lib/pergub.ts"
import { buildNotices, buildTiles, describeResult } from "../../../src/lib/result-display.ts"
import { calculateTax } from "../../../src/lib/tax-calculator.ts"
import type { CalculateTaxResponse } from "../../../src/types/app.ts"

export const onRequestPost: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated()
  if (!hasModules(auth.user, ["calculator"])) return forbidden()
  const unpaid = await paymentRequired(ctx.env, auth.user)
  if (unpaid) return unpaid

  const body = await readJsonObject(ctx.request)
  if (!body.ok) return body.response
  const input = parseTaxInput(body.value, auth.user)
  if (!input.ok) return validationError(input.message)

  const { tanggalBayar, isUjiCoba } = input.value
  const result = resolvePergub(tanggalBayar, isUjiCoba) ? calculateTax(input.value) : null
  const payload: CalculateTaxResponse = {
    result,
    display: result && {
      ...describeResult(result),
      tiles: buildTiles(result),
      notices: buildNotices(input.value, result),
    },
  }
  return jsonResponse(payload)
}
