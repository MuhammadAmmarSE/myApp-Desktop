// One hisaab as a row, on Money and on Today: who gave it and what for, where it stands, and what's
// left with you (or what they owe you). Opens its page.
import clsx from "clsx";
import { HandCoins } from "lucide-react";
import { fundStanding } from "@myapp/core";
import type { FundRow } from "@/lib/funds";
import { navigate } from "@/lib/router";
import { money } from "@/lib/format";

export function FundLine({ row, currency }: { row: FundRow; currency: string }) {
  const { fund: f, summary: s } = row;
  return (
    <button type="button" onClick={() => navigate(`/funds/${f.id}`)} className="flex items-center gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-hover" data-fund={f.id}>
      <span
        className={clsx(
          "grid h-8 w-8 shrink-0 place-items-center rounded-[9px]",
          f.data.closed ? "bg-surface2 text-text3 hairline" : s.state === "over" ? "bg-[color-mix(in_srgb,var(--c-warn)_15%,transparent)] text-warn" : "bg-accent-soft text-accent-text",
        )}
      >
        <HandCoins size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]">
          {f.data.purpose || "Money"} · from {f.data.from}
        </span>
        <span className="block truncate text-[11.5px] text-text3">{[fundStanding(f, s, currency), s.toBuy.length ? `${s.toBuy.length} to buy` : ""].filter(Boolean).join(" · ")}</span>
      </span>
      {!f.data.closed && <span className={clsx("text-[13px] font-medium tnum", s.state === "over" && "text-danger")}>{(s.state === "over" ? "−" : "") + money(Math.abs(s.left), f.data.currency || currency)}</span>}
    </button>
  );
}
