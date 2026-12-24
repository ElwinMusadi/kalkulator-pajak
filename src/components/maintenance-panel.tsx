import { Wrench } from "lucide-react";
import { DeviceNotificationPanel } from "@/components/notification-center";
import { formatTanggalPergub } from "@/lib/pergub";
import type { MaintenanceInfo } from "@/lib/maintenance";

/**
 * Pengganti kalkulator selama belum ada Pergub yang berlaku. Header tetap
 * tampil sehingga pengumuman, pembaruan wajib, dan Kelola User tetap berjalan.
 */
export function MaintenancePanel({
  info,
  isAdmin,
}: {
  info: MaintenanceInfo;
  isAdmin: boolean;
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

      {isAdmin && (
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Sebagai Admin, Anda tetap dapat membuka Kelola User dan mengirim pengumuman
          lewat tombol lonceng.
        </p>
      )}
    </section>
  );
}
