// Your own money with someone, as a row: on Money and on that person's card. Kept with them or lent,
// what's still there (or that it's settled), and late in the warning colour. Opens its page.
import clsx from "clsx";
import { Banknote, HandCoins } from "lucide-react";
import { owedLine, owedSummary, type Rec } from "@myapp/core";
import { navigate } from "@/lib/router";
import { money } from "@/lib/format";

export function OwedLine({ rec: o, currency, today }: { rec: Rec<"owed">; currency: string; today: string }) {
  const { left, overdue } = owedSummary(o, today);
  return (
    <button type="button" onClick={() => navigate(`/owed/${o.id}`)} className="flex items-center gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-hover" data-owed={o.id}>
      <span className={clsx("grid h-8 w-8 shrink-0 place-items-center rounded-[9px]", o.data.closed ? "bg-surface2 text-text3 hairline" : overdue ? "bg-[color-mix(in_srgb,var(--c-warn)_15%,transparent)] text-warn" : "bg-accent-soft text-accent-text")}>
        {o.data.type === "loan" ? <HandCoins size={15} /> : <Banknote size={15} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]">{o.data.type === "loan" ? `Lent to ${o.data.who}` : `With ${o.data.who}`}</span>
        <span className="block truncate text-[11.5px] text-text3">{[owedLine(o, currency, today), o.data.notes].filter(Boolean).join(" · ")}</span>
      </span>
      {!o.data.closed && <span className={clsx("text-[13px] font-medium tnum", overdue && "text-danger")}>{money(left, o.data.currency || currency)}</span>}
    </button>
  );
}
