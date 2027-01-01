import { useEffect, useState, type CSSProperties } from "react";
import { Check, Loader2 } from "lucide-react";
import { UPDATE_APPLY_MS } from "@/lib/pwa-update";
import { cn } from "@/lib/utils";

/** `until`: bagian dari UPDATE_APPLY_MS saat langkahnya selesai. */
const STEPS = [
  { label: "Mengunduh versi terbaru", until: 0.42 },
  { label: "Memasang pembaruan", until: 0.78 },
  { label: "Membuka versi baru", until: 1 },
];

/**
 * Animasi selama versi baru dipasang (status `applying`). Langkah terakhir
 * tetap berputar sampai halaman benar-benar dimuat ulang.
 */
export function UpdateProgress({ className }: { className?: string }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const timers = STEPS.slice(0, -1).map(({ until }, index) =>
      window.setTimeout(() => setStep(index + 1), until * UPDATE_APPLY_MS),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const started = step === 0 ? 0 : STEPS[step - 1].until;
  return (
    <div data-update-progress={step + 1} className={cn("flex flex-col gap-3.5", className)}>
      <div
        role="progressbar"
        aria-label="Memasang versi baru"
        aria-valuetext={STEPS[step].label}
        className="h-1.5 overflow-hidden rounded-full bg-navy-800/12"
      >
        {/* Lewat variabel: gaya inline langsung akan mengalahkan titik awal w-0. */}
        <div
          className="h-full w-(--isi) rounded-full bg-navy-800 transition-[width] duration-(--lama) ease-out motion-reduce:transition-none starting:w-0"
          style={
            {
              "--isi": `${STEPS[step].until * 100}%`,
              "--lama": `${(STEPS[step].until - started) * UPDATE_APPLY_MS}ms`,
            } as CSSProperties
          }
        />
      </div>
      <ol className="flex flex-col gap-2">
        {STEPS.map(({ label }, index) => (
          <li
            key={label}
            className={cn(
              "flex items-center gap-2 text-[13px] leading-snug transition-colors duration-300",
              index > step ? "text-muted-foreground/60" : "text-foreground",
              index === step && "font-semibold",
            )}
          >
            <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
              {index < step ? (
                <Check className="animate-value-settle size-4 text-success" strokeWidth={2.5} />
              ) : index === step ? (
                <Loader2 className="size-4 animate-spin text-navy-800" />
              ) : (
                <span className="size-1.5 rounded-full bg-muted-foreground/35" />
              )}
            </span>
            {label}
          </li>
        ))}
      </ol>
    </div>
  );
}
