/**
 * Klien Core API Midtrans (https://docs.midtrans.com/reference/qris): membuat
 * QRIS dan membaca status resminya.
 */

import type { MidtransConfig } from "./config.ts"

const CREATE_TIMEOUT_MS = 15_000
/** Midtrans menunggu jawaban notifikasi paling lama 15 detik. */
const STATUS_TIMEOUT_MS = 8_000

const PAID_STATUSES = new Set(["settlement", "capture"])
const CLOSED_STATUSES = new Set(["expire", "cancel", "deny", "failure", "refund"])

export type MidtransErrorReason = "network" | "http" | "response"

export class MidtransError extends Error {
  readonly reason: MidtransErrorReason
  /** Kode Midtrans, mis. 401 = kunci salah, 402 = QRIS belum aktif. */
  readonly status: number | undefined

  constructor(reason: MidtransErrorReason, status?: number) {
    super(`Midtrans ${reason}`)
    this.name = "MidtransError"
    this.reason = reason
    this.status = status
  }
}

const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : ""

export const isPaidStatus = (status: unknown) => PAID_STATUSES.has(text(status).toLowerCase())

/**
 * Hasil sebenarnya ada di `status_code` pada isi respons; status HTTP-nya dapat
 * tetap 200 walau permintaan ditolak.
 */
async function call(
  config: MidtransConfig,
  path: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ code: number; body: Record<string, unknown> }> {
  let response: Response
  let parsed: unknown
  try {
    const headers = new Headers(init.headers)
    headers.set("Accept", "application/json")
    headers.set("Authorization", `Basic ${btoa(`${config.serverKey}:`)}`)
    response = await fetch(`${config.baseUrl}/v2${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
    parsed = await response.json().catch(() => null)
  } catch {
    throw new MidtransError("network")
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new MidtransError(response.ok ? "response" : "http", response.status)
  }
  const body = parsed as Record<string, unknown>
  return { code: Number(body.status_code) || response.status, body }
}

export interface CreateQrisInput {
  orderId: string
  amount: number
  /** Nama barang di dashboard Midtrans, maksimal 50 karakter. */
  description: string
  notificationUrl: string
  expiryMinutes: number
}

/** Mengembalikan isi kode QRIS. Data user tidak ikut dikirim. */
export async function createQrisTransaction(
  config: MidtransConfig,
  input: CreateQrisInput,
): Promise<string> {
  const { code, body } = await call(
    config,
    "/charge",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Override-Notification": input.notificationUrl,
      },
      body: JSON.stringify({
        payment_type: "qris",
        transaction_details: { order_id: input.orderId, gross_amount: input.amount },
        item_details: [
          { id: "langganan", price: input.amount, quantity: 1, name: input.description },
        ],
        custom_expiry: { expiry_duration: input.expiryMinutes, unit: "minute" },
      }),
    },
    CREATE_TIMEOUT_MS,
  )
  if (code !== 201 && code !== 200) throw new MidtransError("http", code)
  const qrString = text(body.qr_string)
  if (
    !qrString ||
    text(body.order_id) !== input.orderId ||
    Number(body.gross_amount) !== input.amount
  ) {
    throw new MidtransError("response", code)
  }
  return qrString
}

export interface TransactionStatus {
  outcome: "paid" | "pending" | "closed"
  amount: number
}

export async function getTransactionStatus(
  config: MidtransConfig,
  orderId: string,
): Promise<TransactionStatus> {
  const { code, body } = await call(
    config,
    `/${encodeURIComponent(orderId)}/status`,
    { method: "GET" },
    STATUS_TIMEOUT_MS,
  )
  // Order yang tidak dikenal (mis. akun Midtrans diganti) tidak mungkin dibayar.
  if (code === 404) return { outcome: "closed", amount: 0 }

  const status = text(body.transaction_status).toLowerCase()
  if (!status || text(body.order_id) !== orderId) {
    throw new MidtransError(code >= 400 ? "http" : "response", code)
  }
  const fraud = text(body.fraud_status).toLowerCase()
  const accepted = !fraud || fraud === "accept"
  return {
    outcome:
      isPaidStatus(status) && accepted ? "paid" : CLOSED_STATUSES.has(status) ? "closed" : "pending",
    amount: Number(body.gross_amount),
  }
}
