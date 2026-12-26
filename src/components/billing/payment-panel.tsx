import { useEffect, useRef, useState } from "react";
import { CalendarClock, CircleCheck, HeartHandshake, X } from "lucide-react";
import { QrisCheckout } from "@/components/billing/qris-checkout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  coverageEnd,
  formatActiveUntil,
  formatCoverage,
  formatDate,
} from "@/lib/billing-period";
import { formatRupiah } from "@/lib/format";
import type { BillingStatus } from "@/types/billing";

function Disclaimer() {
  return (
    <p className="text-pretty text-center text-[13px] leading-relaxed text-muted-foreground">
      Biaya ini untuk layanan aplikasi, bukan pajak kendaraan atau biaya resmi SAMSAT.
    </p>
  );
}

/** Pengganti kalkulator saat masa aktif habis. Header tetap tampil. */
export function PaymentPanel({ billing }: { billing: BillingStatus }) {
  return (
    <section
      aria-labelledby="payment-title"
      data-payment="due"
      className="surface-card mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-5 py-9 text-center sm:px-10 sm:py-12"
    >
      <span
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-2xl bg-navy-900 text-gold-500"
      >
        <HeartHandshake className="size-6" />
      </span>

      <div className="flex flex-col gap-3">
        <h2
          id="payment-title"
          className="text-balance text-xl font-bold leading-tight tracking-tight text-foreground sm:text-2xl"
        >
          Dukung Kalkulator Pajak Tetap Berjalan
        </h2>
        <p className="text-pretty text-[15px] leading-relaxed text-muted-foreground">
          Supaya aplikasi tetap cepat, aman, dan mengikuti aturan terbaru, ada biaya rutin
          setiap bulan: server dan domain, pemeliharaan, serta pembaruan tarif dan fitur.
        </p>
        <p className="text-pretty text-[15px] leading-relaxed text-muted-foreground">
          Kontribusi Anda{" "}
          <strong className="numeric font-bold text-foreground">
            {formatRupiah(billing.amount)} per bulan
          </strong>
          , kurang dari <span className="numeric">{formatRupiah(1000)}</span> per hari. Aplikasi
          langsung aktif setelah pembayaran diterima.
        </p>
      </div>

      <p className="text-balance rounded-lg bg-muted/60 px-4 py-2.5 text-[15px] font-semibold text-foreground">
        Bayar hari ini, aktif sampai{" "}
        <span className="numeric whitespace-nowrap">
          {formatDate(coverageEnd(billing.startsOn))}
        </span>
      </p>

      <QrisCheckout billing={billing} />

      <div className="flex flex-col gap-1.5">
        <Disclaimer />
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Ada kendala pembayaran? Hubungi Admin.
        </p>
      </div>
    </section>
  );
}

/** Pengingat 4 hari sebelum terkunci: aplikasi masih terbuka. */
export function PaymentReminder({ billing }: { billing: BillingStatus }) {
  const [open, setOpen] = useState(false);
  const range = formatCoverage(billing.startsOn);
  return (
    <section
      aria-labelledby="payment-reminder-title"
      data-payment="reminder"
      className="surface-card flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:px-6"
    >
      <span
        aria-hidden="true"
        className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-500 sm:flex"
      >
        <CalendarClock className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2
          id="payment-reminder-title"
          className="text-[15px] font-bold leading-snug text-foreground"
        >
          Bayar sebelum{" "}
          <span className="numeric">{formatDate(billing.dueOn)}</span> agar aplikasi
          tetap terbuka
        </h2>
        <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
          <span className="numeric">{formatRupiah(billing.amount)}</span> untuk{" "}
          <span className="numeric">{range}</span>. Membayar lebih awal tidak mengurangi masa
          aktif.
        </p>
      </div>
      <Button type="button" className="shrink-0" onClick={() => setOpen(true)}>
        Bayar sekarang
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bayar biaya aplikasi</DialogTitle>
            <DialogDescription>
              <span className="numeric">{formatRupiah(billing.amount)}</span> untuk{" "}
              <span className="numeric">{range}</span>.
            </DialogDescription>
          </DialogHeader>
          <QrisCheckout billing={billing} />
          <Disclaimer />
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * Konfirmasi setelah pembayaran masuk. Tampil di atas halaman, sedangkan
 * pengguna baru saja melihat kode QR di bawah: gulir ke kartunya.
 */
export function PaymentReceived({
  dueOn,
  onClose,
}: {
  dueOn: string;
  onClose: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => cardRef.current?.scrollIntoView({ block: "center" }), []);

  return (
    <div
      ref={cardRef}
      role="status"
      data-payment="received"
      className="surface-card relative flex items-start gap-3 py-4 pl-5 pr-12 sm:pl-6"
    >
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
      <p className="text-[15px] leading-relaxed text-foreground">
        <strong className="font-bold">Pembayaran diterima. Terima kasih!</strong> Aplikasi
        aktif sampai <span className="numeric">{formatActiveUntil(dueOn)}</span>.
      </p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup pesan"
        className="absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
