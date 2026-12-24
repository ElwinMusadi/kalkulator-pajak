/** src/lib/billing-api.ts — Client endpoint langganan. Kontrak: `@/types/billing`. */

import type {
  AdminPaymentsResponse,
  CheckPaymentRequest,
  CheckPaymentResponse,
  CreateQrisResponse,
  MarkPaidRequest,
  UpdateSubscriptionRequest,
} from "@/types/billing"
import { apiRequest } from "./http"

export function createQris(): Promise<CreateQrisResponse> {
  return apiRequest<CreateQrisResponse>("/api/billing/qris", { method: "POST" })
}

export function checkPayment(body: CheckPaymentRequest): Promise<CheckPaymentResponse> {
  return apiRequest<CheckPaymentResponse>("/api/billing/check", { method: "POST", body })
}

const userPath = (id: string) => `/api/admin/users/${encodeURIComponent(id)}`

export const adminBillingApi = {
  updateSubscription(id: string, body: UpdateSubscriptionRequest): Promise<void> {
    return apiRequest<void>(`${userPath(id)}/subscription`, { method: "PUT", body })
  },
  listPayments(id: string, signal?: AbortSignal): Promise<AdminPaymentsResponse> {
    return apiRequest<AdminPaymentsResponse>(`${userPath(id)}/payments`, { signal })
  },
  markPaid(id: string, body: MarkPaidRequest): Promise<void> {
    return apiRequest<void>(`${userPath(id)}/payments`, { method: "POST", body })
  },
}
