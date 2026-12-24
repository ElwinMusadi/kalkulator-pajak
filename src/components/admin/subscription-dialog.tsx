import { useEffect, useState } from "react"
import { AdminDialog } from "@/components/admin/admin-dialog"
import type { UserDialogProps } from "@/components/admin/user-dialogs"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useMutation } from "@/hooks/use-mutation"
import { adminBillingApi } from "@/lib/billing-api"
import {
  BILLING_AMOUNT,
  BILLING_NOTICE_DAYS,
  coverageEnd,
  formatActiveUntil,
  formatCoverage,
  formatDate,
} from "@/lib/billing-period"
import { formatDateTime, formatRupiah } from "@/lib/format"
import { isAbortError, isApiError } from "@/lib/http"
import type { AdminPayment, AdminSubscription } from "@/types/billing"

function statusText({ state, dueOn }: AdminSubscription): string {
  switch (state) {
    case "paid":
      return `Aktif sampai ${formatActiveUntil(dueOn)}`
    case "upcoming":
    case "reminder":
      return `Terkunci mulai ${formatDate(dueOn)} bila belum membayar`
    case "due":
      return `Terkunci sejak ${formatDate(dueOn)}`
  }
}

export function SubscriptionDialog({ user, onClose, onDone }: UserDialogProps) {
  const subscription = user.subscription ?? null
  const [required, setRequired] = useState(subscription !== null)
  const [confirmPaid, setConfirmPaid] = useState(false)
  const { submitting, error, run } = useMutation()
  const hasChanges = required !== (subscription !== null)

  async function handleSubmit() {
    if (!hasChanges) return
    const ok = await run(() => adminBillingApi.updateSubscription(user.id, { required }))
    if (ok) {
      onDone(
        required
          ? `${user.username} sekarang wajib langganan.`
          : `${user.username} tidak lagi wajib langganan.`,
      )
    }
  }

  async function handleMarkPaid({ dueOn, startsOn }: AdminSubscription) {
    const ok = await run(() => adminBillingApi.markPaid(user.id, { dueOn }))
    if (ok) onDone(`${user.username} aktif sampai ${formatDate(coverageEnd(startsOn))}.`)
  }

  return (
    <AdminDialog
      title="Langganan"
      description={
        <>
          Biaya aplikasi untuk{" "}
          <span className="font-medium text-foreground">{user.name}</span>.
        </>
      }
      submitLabel="Simpan"
      submitting={submitting}
      submitDisabled={!hasChanges}
      error={error}
      onSubmit={() => void handleSubmit()}
      onClose={onClose}
    >
      <label
        htmlFor="subscription-required"
        className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border px-4 py-3"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">Wajib langganan</span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
            {formatRupiah(BILLING_AMOUNT)} per bulan, dihitung dari tanggal user membayar.
            User yang baru dipilih punya waktu paling sedikit {BILLING_NOTICE_DAYS} hari
            sebelum aplikasinya terkunci.
          </span>
        </span>
        <Switch
          id="subscription-required"
          checked={required}
          onCheckedChange={setRequired}
          disabled={submitting}
        />
      </label>

      {subscription && required && (
        <div className="flex flex-col gap-3 rounded-lg bg-muted/40 px-4 py-3">
          <p className="numeric text-sm font-medium text-foreground">
            {statusText(subscription)}
          </p>
          {subscription.state !== "paid" &&
            (confirmPaid ? (
              <div className="flex flex-col gap-2.5 border-t pt-3">
                <p className="text-[13px] leading-relaxed text-foreground">
                  Tandai lunas hanya bila {formatRupiah(BILLING_AMOUNT)} sudah Anda terima di
                  luar QRIS. User ini akan aktif untuk{" "}
                  <span className="numeric font-medium">
                    {formatCoverage(subscription.startsOn)}
                  </span>
                  . Tanda ini tercatat atas nama Anda dan tidak dapat dibatalkan dari aplikasi.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={submitting}
                    onClick={() => void handleMarkPaid(subscription)}
                  >
                    Ya, tandai lunas
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => setConfirmPaid(false)}
                  >
                    Tidak jadi
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="self-start"
                disabled={submitting}
                onClick={() => setConfirmPaid(true)}
              >
                Tandai lunas
              </Button>
            ))}
        </div>
      )}

      <PaymentHistory userId={user.id} />
    </AdminDialog>
  )
}

function PaymentHistory({ userId }: { userId: string }) {
  const [payments, setPayments] = useState<AdminPayment[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    adminBillingApi
      .listPayments(userId, controller.signal)
      .then(({ payments: list }) => setPayments(list))
      .catch((err: unknown) => {
        if (isAbortError(err)) return
        setError(isApiError(err) ? err.message : "Riwayat pembayaran gagal dimuat.")
      })
    return () => controller.abort()
  }, [userId])

  return (
    <section aria-labelledby="payment-history-title">
      <h3 id="payment-history-title" className="text-sm font-medium text-foreground">
        Riwayat pembayaran
      </h3>
      {error ? (
        <p className="mt-1.5 text-[13px] text-destructive">{error}</p>
      ) : payments === null ? (
        <p className="mt-1.5 text-[13px] text-muted-foreground">Memuat…</p>
      ) : payments.length === 0 ? (
        <p className="mt-1.5 text-[13px] text-muted-foreground">Belum ada pembayaran.</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y rounded-lg border">
          {payments.map((payment) => (
            <li key={payment.id} className="px-4 py-2.5 text-[13px] leading-relaxed">
              <p className="flex items-baseline justify-between gap-3">
                <span className="numeric font-medium text-foreground">
                  {formatCoverage(payment.startsOn, payment.endsOn)}
                </span>
                <span className="numeric shrink-0 text-foreground">{formatRupiah(payment.amount)}</span>
              </p>
              <p className="break-words text-muted-foreground">
                {payment.method === "manual"
                  ? `Ditandai lunas oleh ${payment.confirmedByName ?? "Admin"}`
                  : `QRIS · ${payment.orderId}`}
                {" · "}
                {formatDateTime(payment.paidAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
