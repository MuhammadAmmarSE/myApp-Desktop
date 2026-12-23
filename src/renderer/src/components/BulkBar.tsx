// The bar that rises when several rows are chosen: how many (and `note`: what they come to), what
// you can do to all of them, All when there are more on the page, and a way to let go. It floats
// over the bottom of the page: in a small window it goes on to a second line rather than past the
// edges, and messages ("Copied 2 notes") show above it.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { Button, Kbd } from "@/components/ui";
import { modKey } from "@/lib/bridge";
import { ease } from "@/theme/motion";

export function BulkBar({ count, note, total = 0, onAll, onClear, children }: { count: number; note?: string; total?: number; onAll?: () => void; onClear: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const open = count > 1;
  useLayoutEffect(() => {
    if (!open) return;
    const root = document.documentElement.style;
    root.setProperty("--bulk-h", `${(ref.current?.offsetHeight || 48) + 12}px`);
    return () => void root.removeProperty("--bulk-h");
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="toolbar"
          aria-label={`${count} chosen`}
          initial={{ opacity: 0, y: 24, x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%" }}
          exit={{ opacity: 0, y: 16, x: "-50%", transition: { duration: 0.14, ease: ease.in } }}
          transition={{ duration: 0.24, ease: ease.out }}
          className="fixed bottom-6 left-1/2 z-[90] flex w-max max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[14px] border border-line px-2 py-1.5 bg-surface2/[0.97] shadow-[var(--shadow-pop)] max-[860px]:[&_kbd]:hidden"
          data-testid="bulk-bar"
        >
          <span className="whitespace-nowrap pl-2 text-[13px] font-semibold tnum">{count} chosen</span>
          {note && <span className="whitespace-nowrap text-[12.5px] text-text2 tnum">{note}</span>}
          {onAll && total > count ? (
            <Button size="sm" variant="ghost" onClick={onAll} kbd={`${modKey()} A`}>
              All {total}
            </Button>
          ) : (
            <span className="w-1" />
          )}
          <span className="mx-1 h-5 w-px bg-line" />
          {children}
          <span className="mx-1 h-5 w-px bg-line" />
          <button type="button" aria-label="Let go of them" onClick={onClear} className="flex h-8 items-center gap-1.5 rounded-[9px] px-2 text-[12.5px] text-text2 hover:bg-hover hover:text-text">
            <X size={14} /> <Kbd>Esc</Kbd>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
