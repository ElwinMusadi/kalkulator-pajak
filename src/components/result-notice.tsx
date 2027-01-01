import { CalendarX, ShieldCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import type { NoticeKind, ResultNotice } from "@/lib/result-display";

const LOOK: Record<NoticeKind, { icon: LucideIcon; className: string }> = {
  "pajak-aktif": { icon: ShieldCheck, className: "bg-success/10 text-success" },
  "stnk-habis": { icon: CalendarX, className: "bg-destructive/10 text-destructive" },
  "plat-kuning": {
    icon: TriangleAlert,
    className: "bg-[var(--plate-kuning-bg)] text-[var(--plate-kuning-fg)]",
  },
};

interface ResultNoticeDialogProps {
  notices: ResultNotice[];
  open: boolean;
  onClose: () => void;
}

/**
 * Pemberitahuan tentang kendaraan begitu total biayanya muncul. Kendaraan yang
 * memenuhi beberapa keadaan mendapat satu modal berisi semuanya, bukan bergantian.
 */
export function ResultNoticeDialog({ notices, open, onClose }: ResultNoticeDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        data-result-notice=""
        className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto"
      >
        {notices.map(({ kind, title, paragraphs }, index) => {
          const { icon: Icon, className } = LOOK[kind];
          // Judul pertama menamai dialog bagi pembaca layar; sisanya judul bagian.
          const Title = index === 0 ? DialogTitle : "h3";
          const body = (
            <div className="flex flex-col gap-3 text-[0.9375rem] leading-relaxed text-muted-foreground">
              {paragraphs.map((paragraph) => (
                <p key={paragraph}>
                  <BoldText text={paragraph} />
                </p>
              ))}
            </div>
          );
          return (
            <section
              key={kind}
              data-notice={kind}
              className={index === 0 ? "flex flex-col gap-4" : "flex flex-col gap-4 border-t border-border/80 pt-5"}
            >
              <span
                className={`flex size-11 items-center justify-center rounded-xl ${className}`}
                aria-hidden="true"
              >
                <Icon className="size-5" />
              </span>
              <Title className="pr-8 text-lg font-bold leading-tight tracking-tight">{title}</Title>
              {index === 0 ? (
                <DialogDescription asChild className="text-[0.9375rem]">
                  {body}
                </DialogDescription>
              ) : (
                body
              )}
            </section>
          );
        })}
        <DialogFooter>
          <Button type="button" size="lg" onClick={onClose}>
            Mengerti
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Teks dengan bagian **tebal**; lihat ResultNotice. */
function BoldText({ text }: { text: string }) {
  return text.split("**").map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="font-semibold text-foreground">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}
