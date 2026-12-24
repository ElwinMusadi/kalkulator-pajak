/** Kontrak langganan bersama frontend dan Pages Functions. */

import type { BillingResolution, BillingState } from "../lib/billing-period.ts"

/** Status tagihan user yang login; null bila tidak ada yang perlu ditagih. */
export interface BillingStatus {
  state: Exclude<BillingState, "upcoming">
  /** 'YYYY-MM-DD': aplikasi terkunci mulai tanggal ini bila belum membayar. */
  dueOn: string
  /** 'YYYY-MM-DD': awal masa aktif bila dibayar sekarang. */
  startsOn: string
  amount: number
  /** Memakai kunci sandbox Midtrans: QR hanya untuk uji coba. */
  sandbox: boolean
}

export interface QrisPayment {
  orderId: string
  qrString: string
  amount: number
  /** Sisa masa berlaku saat respons dibuat; tidak bergantung jam perangkat. */
  remainingMs: number
}

/** `payment` null bila tagihan ternyata sudah lunas saat QR diminta. */
export interface CreateQrisResponse {
  payment: QrisPayment | null
}

export interface CheckPaymentRequest {
  orderId: string
}

export interface CheckPaymentResponse {
  paid: boolean
}

/** Langganan satu user untuk halaman Kelola User; null bila tidak wajib. */
export type AdminSubscription = BillingResolution

export interface UpdateSubscriptionRequest {
  required: boolean
}

export interface AdminPayment {
  id: string
  /** Masa aktif yang dibeli, 'YYYY-MM-DD', termasuk kedua tanggalnya. */
  startsOn: string
  endsOn: string
  amount: number
  method: "qris" | "manual"
  /** Untuk QRIS sama dengan Order ID di dashboard Midtrans. */
  orderId: string
  paidAt: string
  confirmedByName: string | null
}

export interface AdminPaymentsResponse {
  payments: AdminPayment[]
}

/** `dueOn` yang dilihat Admin, agar klik ganda tidak menambah dua bulan. */
export interface MarkPaidRequest {
  dueOn: string
}
