import type { ReactNode } from "react";
import { Bell, BellOff, BellRing, Loader2, RefreshCw, Share, SquarePlus } from "lucide-react";
import { FullScreenState } from "@/components/auth/full-screen-state";
import { Button } from "@/components/ui/button";
import { useDeviceNotifications } from "@/hooks/use-device-notifications";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { usePwaUpdate } from "@/hooks/use-pwa";
import type { PushAvailability } from "@/lib/push";

const WAJIB =
  "Kalkulator Pajak Kendaraan hanya dapat digunakan bila notifikasi diizinkan, supaya perubahan perhitungan langsung sampai ke perangkat ini.";

/**
 * Menahan aplikasi sampai notifikasi diizinkan; lihat notificationGate. Versi
 * baru yang wajib dipasang didahulukan: modalnya tampil di atas aplikasi.
 */
export function NotificationGate({ children }: { children: ReactNode }) {
  const { gate, onEnable } = useDeviceNotifications();
  const updateRequired = usePwaUpdate().status !== "idle";

  if (gate === "open" || updateRequired) return <>{children}</>;
  if (gate === "checking") {
    return (
      <FullScreenState
        busy
        icon={<Loader2 className="animate-spin" />}
        title="Memeriksa notifikasi"
        description={<p>Menyiapkan Kalkulator Pajak Kendaraan…</p>}
      />
    );
  }
  if (gate === "ask") {
    return (
      <FullScreenState
        role="alert"
        tone="warning"
        icon={<BellRing />}
        title="Izin notifikasi diperlukan"
        description={
          <p>
            {WAJIB} Tekan tombol di bawah, lalu pilih <strong>Izinkan</strong>.
          </p>
        }
        action={
          <Button type="button" onClick={onEnable}>
            <Bell aria-hidden="true" />
            Izinkan notifikasi
          </Button>
        }
      />
    );
  }
  return <BlockedScreen />;
}

/** Peramban tidak mau bertanya lagi, jadi izinnya hanya bisa dibuka di pengaturan. */
function BlockedScreen() {
  const { installed, platform } = usePwaInstall();
  const ios = platform === "ios-safari" || platform === "ios-other";
  const android = platform.startsWith("android");
  const steps = ios
    ? [
        <>Buka <strong>Pengaturan</strong> perangkat, lalu <strong>Notifikasi</strong>.</>,
        <>Pilih <strong>Kalkulator Pajak</strong>, lalu nyalakan <strong>Izinkan Notifikasi</strong>.</>,
      ]
    : android && installed
      ? [
          <>Tekan lama ikon Kalkulator Pajak di layar utama, lalu pilih <strong>Info aplikasi</strong>.</>,
          <>Buka <strong>Notifikasi</strong>, lalu nyalakan.</>,
        ]
      : [
          <>{android ? "Ketuk" : "Klik"} ikon di kiri alamat situs, lalu buka <strong>Izin</strong> atau <strong>Setelan situs</strong>.</>,
          <>Ubah <strong>Notifikasi</strong> menjadi <strong>Izinkan</strong>.</>,
        ];
  return (
    <FullScreenState
      role="alert"
      tone="warning"
      icon={<BellOff />}
      title="Notifikasi diblokir"
      description={
        <>
          <p>{WAJIB}</p>
          <Steps items={steps} />
          {!ios && !installed && (
            <p className="mt-3 text-[13px]">
              Jendela penyamaran (incognito) tidak bisa menerima notifikasi. Pakai jendela
              biasa.
            </p>
          )}
        </>
      }
      action={
        <Button type="button" onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden="true" />
          Coba lagi
        </Button>
      }
    />
  );
}

/**
 * iPhone/iPad hanya menerima notifikasi pada aplikasi di Layar Utama, dan di
 * sana user harus masuk lagi. Karena itu layar ini tampil sebelum login: sesi
 * di Safari akan mengunci akun Petugas, yang hanya boleh aktif di satu perangkat.
 */
export function IosInstallScreen({ availability }: { availability: PushAvailability }) {
  return (
    <FullScreenState
      role="alert"
      tone="warning"
      icon={<BellRing />}
      title="Pasang ke Layar Utama"
      description={
        <>
          <p>
            Notifikasi wajib aktif, dan di iPhone/iPad hanya berfungsi bila aplikasi ini
            dipasang ke Layar Utama (iOS 16.4 ke atas).
          </p>
          <Steps
            items={[
              ...(availability === "ios-other-browser"
                ? [<>Buka alamat ini di <strong>Safari</strong>.</>]
                : []),
              <>
                Ketuk{" "}
                <Share className="inline size-4 align-[-3px] text-foreground" aria-hidden="true" />{" "}
                <strong>Bagikan</strong>.
              </>,
              <>
                Pilih{" "}
                <SquarePlus
                  className="inline size-4 align-[-3px] text-foreground"
                  aria-hidden="true"
                />{" "}
                <strong>Tambahkan ke Layar Utama</strong>.
              </>,
              <>Buka aplikasi dari ikonnya, lalu masuk.</>,
            ]}
          />
          <p className="mt-3 text-[13px]">
            Bila akun Anda masih aktif di Safari, minta Admin menghapus sesi lamanya dulu.
          </p>
        </>
      }
    />
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="mt-3 flex flex-col gap-2 text-left">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="numeric step-badge mt-px flex size-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold"
          >
            {index + 1}
          </span>
          <span className="min-w-0 [&_strong]:font-semibold [&_strong]:text-foreground">{item}</span>
        </li>
      ))}
    </ol>
  );
}
