// A long chat: from here the assistant works from a summary of what came before (the server keeps
// what it sends the AI short). A quiet line in the conversation; click it to read the summary the
// assistant now works from. Nothing above it is gone.
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { ChevronDown, ScrollText } from "lucide-react";
import { compactedWords, type Compacted } from "@myapp/core";
import { glide } from "@/theme/motion";

export function CompactedNote({ item }: { item: Compacted }) {
  const [open, setOpen] = useState(false);
  const { title, detail } = compactedWords(item);
  const canOpen = !!item.summary;
  return (
    <div className="flex flex-col gap-2 py-1" data-testid="compacted">
      <button
        type="button"
        disabled={!canOpen}
        onClick={() => setOpen(!open)}
        aria-expanded={canOpen ? open : undefined}
        aria-label={canOpen ? `${title}. ${open ? "Hide" : "Read"} the summary` : title}
        className="group flex items-center gap-3 rounded-[8px] text-[12px] text-text3 transition-colors hover:text-text2 disabled:cursor-default disabled:hover:text-text3"
      >
        <span className="h-px flex-1 bg-line" />
        <ScrollText size={13} className="shrink-0" />
        <span>{title}</span>
        {canOpen && <ChevronDown size={13} className={clsx("shrink-0 transition-transform duration-200", open && "rotate-180")} />}
        <span className="h-px flex-1 bg-line" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="summary" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={glide} className="overflow-hidden">
            <div className="selectable rounded-[14px] p-3.5 glass hairline">
              <p className="mb-2 text-[12px] text-text3">{detail}</p>
              <p className="whitespace-pre-wrap text-[13.5px] text-text [overflow-wrap:anywhere]" data-testid="compacted-summary">
                {item.summary}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
