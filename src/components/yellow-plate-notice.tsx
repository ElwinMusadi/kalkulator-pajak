import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface YellowPlateNoticeProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Pemberitahuan saat hasil penetapan kendaraan plat kuning keluar: total
 * hanya kisaran karena biaya pasti menunggu Penetapan Jasa Raharja di loket.
 */
export function YellowPlateNotice({ open, onClose }: YellowPlateNoticeProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        data-yellow-plate-notice=""
        className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto"
      >
        <DialogHeader className="gap-4">
          <span
            className="flex size-11 items-center justify-center rounded-xl bg-[var(--plate-kuning-bg)] text-[var(--plate-kuning-fg)]"
            aria-hidden="true"
          >
            <TriangleAlert className="size-5" />
          </span>
          <DialogTitle>Total Biaya Plat Kuning Bersifat Kisaran</DialogTitle>
        </DialogHeader>
        <DialogDescription asChild>
          <div className="flex flex-col gap-3 text-[0.9375rem]">
            <p>
              Total biaya yang muncul untuk kendaraan plat kuning ini adalah{" "}
              <strong className="font-semibold text-foreground">
                perkiraan, bukan biaya pasti
              </strong>
              .
            </p>
            <p>
              Kendaraan plat kuning harus melalui proses{" "}
              <strong className="font-semibold text-foreground">
                Penetapan Jasa Raharja (JR) di Loket SAMSAT
              </strong>
              .
            </p>
          </div>
        </DialogDescription>
        <DialogFooter>
          <Button type="button" size="lg" onClick={onClose}>
            Mengerti
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
