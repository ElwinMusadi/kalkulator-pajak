import { useMemo } from "react";
import { CircleAlert, Download, Loader2, QrCode, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQrisPayment } from "@/hooks/use-qris-payment";
import { formatRupiah } from "@/lib/format";
import { createQrCode, saveQrImage } from "@/lib/qr-code";
import type { BillingStatus } from "@/types/billing";

function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Tombol bayar, kode QRIS, dan pengecekan. Dipakai layar terkunci dan dialog. */
export function QrisCheckout({ billing }: { billing: BillingStatus }) {
  const qris = useQrisPayment();
  const { phase, payment, remainingMs, checking, message } = qris;
  const code = useMemo(
    () => (payment ? createQrCode(payment.qrString) : null),
    [payment],
  );

  async function handleSave() {
    if (!code || !payment) return;
    try {
      await saveQrImage(code, `qris-kalkulator-pajak-${payment.orderId}.png`);
    } catch {
      qris.setMessage("Gambar QR gagal disimpan. Ambil tangkapan layar sebagai gantinya.");
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-4" data-qris={phase}>
      {billing.sandbox && (
        <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-1.5 text-[13px] leading-snug text-foreground">
          Mode uji coba Midtrans. Kode QR ini tidak menerima uang sungguhan.
        </p>
      )}

      {(phase === "ready" || phase === "expired") && code && payment ? (
        <>
          <div className="relative w-full max-w-72">
            <svg
              viewBox={`0 0 ${code.size} ${code.size}`}
              role="img"
              aria-label={`Kode QRIS pembayaran ${formatRupiah(payment.amount)}`}
              shapeRendering="crispEdges"
              className="block w-full rounded-xl border border-border bg-white"
            >
              <path d={code.path} fill="#000" opacity={phase === "expired" ? 0.08 : 1} />
            </svg>
            {phase === "expired" && (
              <p className="absolute inset-0 flex items-center justify-center px-8 text-center">
                <span className="rounded-md bg-white px-3 py-2 text-[15px] font-semibold leading-snug text-foreground">
                  Kode QR sudah tidak berlaku
                </span>
              </p>
            )}
          </div>

          {phase === "ready" ? (
            <>
              <p className="text-center text-[15px] leading-relaxed text-foreground">
                Pindai lalu bayar{" "}
                <strong className="numeric font-bold">{formatRupiah(payment.amount)}</strong>
                <span className="block text-sm text-muted-foreground">
                  Kode berlaku <span className="numeric">{formatCountdown(remainingMs)}</span>{" "}
                  lagi
                </span>
              </p>
              <p className="max-w-sm text-pretty text-center text-[13px] leading-relaxed text-muted-foreground">
                Membayar dari HP ini? Simpan gambar QR, buka aplikasi bank atau dompet
                digital, pilih QRIS, lalu ambil gambarnya dari galeri.
              </p>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <Button type="button" variant="outline" onClick={() => void handleSave()}>
                  <Download aria-hidden="true" />
                  Simpan gambar QR
                </Button>
                <Button
                  type="button"
                  onClick={() => void qris.check()}
                  disabled={checking}
                  aria-busy={checking || undefined}
                >
                  {checking && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {checking ? "Mengecek…" : "Saya sudah bayar"}
                </Button>
              </div>
            </>
          ) : (
            <Button type="button" size="lg" onClick={() => void qris.create()}>
              <RefreshCw aria-hidden="true" />
              Buat kode QR baru
            </Button>
          )}
        </>
      ) : (
        <Button
          type="button"
          size="lg"
          className="w-full sm:w-auto"
          onClick={() => void qris.create()}
          disabled={phase === "creating"}
          aria-busy={phase === "creating" || undefined}
        >
          {phase === "creating" ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <QrCode aria-hidden="true" />
          )}
          {phase === "creating" ? "Membuat kode QR…" : "Bayar dengan QRIS"}
        </Button>
      )}

      <div aria-live="polite" aria-atomic="true" className="w-full">
        {message && (
          <p className="mx-auto flex max-w-md items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-left text-sm leading-snug text-foreground">
            <CircleAlert
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
