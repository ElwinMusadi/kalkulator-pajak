/**
 * GET /api/tax/rules — TaxRulesResponse: masa berlaku Pergub, status
 * maintenance, dan pilihan form untuk aplikasi Android.
 */

import { parseISO } from "date-fns"
import { hasModules } from "../../../server/auth/permissions.ts"
import { nowMs } from "../../../server/clock.ts"
import { forbidden, jsonResponse, unauthenticated } from "../../../server/http.ts"
import type { AppFunction } from "../../../server/types.ts"
import { witaDate } from "../../../src/lib/billing-period.ts"
import { getMaintenance } from "../../../src/lib/maintenance.ts"
import { PERGUB_RULES } from "../../../src/lib/pergub.ts"
import { bergantungCc } from "../../../src/lib/swdkllj.ts"
import type { TaxRulesResponse } from "../../../src/types/app.ts"
import {
  BIAYA_LAYANAN_KEYS,
  BIAYA_LAYANAN_LABEL,
  BIAYA_LAYANAN_MAX,
  BOBOT_MAP,
  WARNA_PLAT_LABEL,
  WARNA_PLAT_OPTIONS,
  type JenisKendaraan,
} from "../../../src/types/tax.ts"

export const onRequestGet: AppFunction = async (ctx) => {
  const auth = ctx.data.auth
  if (!auth) return unauthenticated()
  if (!hasModules(auth.user, ["calculator"])) return forbidden()

  // Jam server UTC: hari ini harus dari WITA, atau pergantian Pergub telat 8 jam.
  const today = witaDate(nowMs())
  const payload: TaxRulesResponse = {
    today,
    maintenance: getMaintenance(parseISO(today)),
    pergub: PERGUB_RULES,
    jenisKendaraan: (Object.keys(BOBOT_MAP) as JenisKendaraan[]).map((value) => ({
      value,
      bobot: BOBOT_MAP[value],
      bergantungCc: bergantungCc(value),
    })),
    warnaPlat: WARNA_PLAT_OPTIONS.map((value) => ({ value, label: WARNA_PLAT_LABEL[value] })),
    biayaLayanan: BIAYA_LAYANAN_KEYS.map((key) => ({ key, label: BIAYA_LAYANAN_LABEL[key] })),
    biayaLayananMax: BIAYA_LAYANAN_MAX,
  }
  return jsonResponse(payload)
}
