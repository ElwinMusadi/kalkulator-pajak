/**
 * Konfigurasi langganan. `SUBSCRIPTION_START_DATE` ('YYYY-MM-DD') sekaligus
 * sakelar dan tanggal terkunci paling awal: kosong = fitur nonaktif seluruhnya.
 */

import { isCalendarDate } from "../../src/lib/billing-period.ts"
import { logEvent } from "../http.ts"
import type { Env } from "../types.ts"

export interface MidtransConfig {
  serverKey: string
  baseUrl: string
  sandbox: boolean
}

const trimmed = (value: string | undefined) => value?.trim() || undefined

export function billingStartDate(env: Env): string | null {
  const value = trimmed(env.SUBSCRIPTION_START_DATE)
  if (!value) return null
  if (isCalendarDate(value)) return value
  logEvent("error", "billing_start_date_invalid")
  return null
}

/**
 * Lingkungan Midtrans mengikuti kunci yang terpasang, sehingga kunci sandbox
 * tidak mungkin terkirim ke server production atau sebaliknya.
 */
export function isSandbox(env: Env): boolean {
  return !trimmed(env.MIDTRANS_SERVER_KEY) && Boolean(trimmed(env.MIDTRANS_SERVER_KEY_SANDBOX))
}

export function midtransConfig(env: Env): MidtransConfig | null {
  const sandbox = isSandbox(env)
  const serverKey = trimmed(sandbox ? env.MIDTRANS_SERVER_KEY_SANDBOX : env.MIDTRANS_SERVER_KEY)
  if (!serverKey) return null
  return {
    serverKey,
    baseUrl: `https://api.${sandbox ? "sandbox." : ""}midtrans.com`,
    sandbox,
  }
}
