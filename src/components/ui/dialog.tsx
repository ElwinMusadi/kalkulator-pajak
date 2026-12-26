import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

interface DialogPresenceValue {
  open: boolean
  onExited: () => void
}

const DialogPresenceContext = React.createContext<DialogPresenceValue | null>(null)

/**
 * Pembungkus dialog yang dipasang bersyarat. Saat isinya menjadi `null`, dialog
 * terakhir ditahan apa adanya sampai animasi tutupnya selesai. Dialog yang
 * dibuka lagi sebelum itu selalu mulai dari awal (`session`), sehingga isian
 * dialog sebelumnya tidak terbawa.
 */
function DialogPresence({ children }: { children: React.ReactElement | null }) {
  const open = children !== null
  const [state, setState] = React.useState({ open, node: children, session: 0 })
  if (open !== state.open || (open && children !== state.node)) {
    setState({
      open,
      node: children ?? state.node,
      session: open && !state.open ? state.session + 1 : state.session,
    })
  }
  const onExited = React.useCallback(
    () => setState((current) => (current.open ? current : { ...current, node: null })),
    [],
  )
  const value = React.useMemo(() => ({ open, onExited }), [open, onExited])
  return (
    <DialogPresenceContext.Provider value={value}>
      <React.Fragment key={state.session}>{state.node}</React.Fragment>
    </DialogPresenceContext.Provider>
  )
}

/** Isi dialog dilepas Radix setelah animasi tutup: beri tahu DialogPresence. */
function DialogExitSignal() {
  const onExited = React.useContext(DialogPresenceContext)?.onExited
  React.useEffect(() => onExited, [onExited])
  return null
}

function Dialog({ open, ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const presence = React.useContext(DialogPresenceContext)
  return <DialogPrimitive.Root open={presence?.open === false ? false : open} {...props} />
}

const DialogTrigger = DialogPrimitive.Trigger
const DialogPortal = DialogPrimitive.Portal
const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-navy-950/55 backdrop-blur-[2px] duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** false untuk dialog yang tidak boleh ditutup pengguna (mis. pembaruan wajib). */
    showCloseButton?: boolean
  }
>(({ className, children, showCloseButton = true, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-5 rounded-2xl border border-border/80 bg-card p-6 text-card-foreground shadow-float duration-200 data-[state=closed]:pointer-events-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
        className,
      )}
      {...props}
    >
      {children}
      <DialogExitSignal />
      {showCloseButton && (
        <DialogPrimitive.Close className="absolute right-3 top-3 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none">
          <X className="size-4" />
          <span className="sr-only">Tutup</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive.Content.displayName

function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col gap-1.5 pr-8 text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  )
}

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-bold leading-tight tracking-tight", className)}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm leading-relaxed text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPresence,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
