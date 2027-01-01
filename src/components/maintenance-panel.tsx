import { FlaskConical, Wrench } from "lucide-react";
import { DeviceNotificationPanel } from "@/components/notification-center";
import { Button } from "@/components/ui/button";
import { formatTanggalPergub } from "@/lib/pergub";
import type { MaintenanceInfo } from "@/lib/maintenance";

/**
 * Pengganti kalkulator selama belum ada Pergub yang berlaku. Header tetap
 * tampil sehingga pengumuman, pembaruan wajib, dan Kelola User tetap berjalan.
 */
export function MaintenancePanel({
  info,
  onTest,
}: {
  info: MaintenanceInfo;
  /** Hanya Admin: menonaktifkan maintenance di perangkat ini. */
  onTest?: () => void;
}) {
  return (
    <section
      aria-labelledby="maintenance-title"
      data-maintenance=""
      className="surface-card mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-5 py-9 text-center sm:px-10 sm:py-12"
    >
      <span
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-2xl bg-navy-900 text-gold-500"
      >
        <Wrench className="size-6" />
      </span>

      <div className="flex flex-col gap-3">
        <h2
          id="maintenance-title"
          className="text-balance text-xl font-bold leading-tight tracking-tight text-foreground sm:text-2xl"
        >
          Kalkulator Pajak Sedang Maintenance
        </h2>
        <p className="text-pretty text-[15px] leading-relaxed text-muted-foreground">
          Kami sedang menyesuaikan perhitungan pajak dengan{" "}
          <strong className="font-semibold text-foreground">
            Pergub terbaru tahun {info.tahun}
          </strong>
          . Kalkulator dibuka kembali setelah penyesuaian selesai.
        </p>
        <p className="text-pretty text-[13px] leading-relaxed text-muted-foreground">
          {info.aturanTerakhir.label} berakhir pada{" "}
          {formatTanggalPergub(info.aturanTerakhir.sampai)}, jadi perhitungan lama tidak
          dipakai lagi agar nominalnya tidak keliru.
        </p>
      </div>

      <DeviceNotificationPanel />

      {onTest && (
        <div className="flex w-full flex-col items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full sm:w-auto"
            onClick={onTest}
          >
            <FlaskConical aria-hidden="true" />
            Nonaktifkan maintenance
          </Button>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Khusus Admin, untuk uji coba. Kalkulator hanya terbuka untuk Anda di perangkat
            ini; Petugas tetap melihat halaman maintenance.
          </p>
        </div>
      )}
    </section>
  );
}

/** Selalu tampil di atas kalkulator selama Admin menguji di masa maintenance. */
export function MaintenanceTestBanner({
  info,
  onEnd,
}: {
  info: MaintenanceInfo;
  onEnd: () => void;
}) {
  return (
    <section
      aria-labelledby="uji-coba-title"
      data-maintenance="test"
      className="surface-card flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:px-6"
    >
      <span
        aria-hidden="true"
        className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-500 sm:flex"
      >
        <FlaskConical className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2
          id="uji-coba-title"
          className="text-[15px] font-bold leading-snug text-foreground"
        >
          Uji coba: maintenance dinonaktifkan
        </h2>
        <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
          Hanya Anda yang melihat kalkulator. Tanggal bayar setelah{" "}
          {formatTanggalPergub(info.aturanTerakhir.sampai)} dihitung dengan{" "}
          {info.aturanTerakhir.shortLabel}, jadi jangan dipakai untuk penetapan.
        </p>
      </div>
      <Button type="button" variant="outline" className="shrink-0" onClick={onEnd}>
        Aktifkan maintenance
      </Button>
    </section>
  );
}
