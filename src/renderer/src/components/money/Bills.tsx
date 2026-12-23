// The month's bills on Money: every entry marked "every month" stands for one. The ones not noted
// yet come first, by their day; Note it adds this month's at the same amount, and clicking a bill
// opens it first, for one that's different each month. A bill that has ended comes off with "Not
// monthly any more", which leaves its entries where they are. The phone's Bills.tsx is the same.
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ArrowDownLeft, CheckCircle2, MoreHorizontal, Pencil, Receipt, Repeat, Repeat2 } from "lucide-react";
import { billDay, billEntry, billMarks, daysBetween, daysWord, monthlyBills, type Bill, type Rec } from "@myapp/core";
import { Button, Card, CardTitle, Empty, IconButton, Menu, toast, useContextMenu } from "@/components/ui";
import { useRecords } from "@/store/records";
import { edit } from "@/store/ui";
import { monthTitle } from "@/lib/money";
import { dayWord, money, shortDate } from "@/lib/format";

type B = Bill<Rec<"money">>;
const notedOn = (w: string) => (/^(today|yesterday|tomorrow)$/i.test(w) ? `Noted ${w.toLowerCase()}` : `Noted on ${w}`);

// a bill that ended: the mark comes off every entry of it (they stay). Returns the undo.
export function endBill(all: Rec<"money">[], entry: Rec<"money">): () => void {
  const marked = billMarks(all, entry);
  for (const m of marked) useRecords.getState().update<"money">(m.id, { recurring: null });
  return () => marked.forEach((m) => useRecords.getState().update<"money">(m.id, { recurring: "monthly" }));
}

export function Bills({ all, month, today, currency }: { all: Rec<"money">[]; month: string; today: string; currency: string }) {
  const ctx = useContextMenu();
  const [showNoted, setShowNoted] = useState(false);
  const bills = useMemo(() => monthlyBills(all, month), [all, month]);
  const left = bills.filter((b) => !b.noted).sort((a, b) => billDay(a, month).localeCompare(billDay(b, month)));
  const noted = bills.filter((b) => b.noted);
  // a few that are done stay in sight; many fold away under the ones still to note
  const fold = noted.length > 4 && left.length > 0;
  const shown = [...left, ...(fold && !showNoted ? [] : noted)];

  const note = (b: B) => {
    const rec = useRecords.getState().create("money", billEntry(b, month, today));
    toast.undo(`Noted ${b.name} for ${monthTitle(month)}`, () => useRecords.getState().remove(rec.id));
  };
  const openBill = (b: B) => (b.noted ? edit("money", b.noted) : edit("money", null, billEntry(b, month, today)));
  const end = (b: B) => toast.undo(`${b.name} isn't monthly any more`, endBill(all, b.latest));
  const menu = (b: B) => [
    b.noted ? { label: "Edit this month's", icon: Pencil, onSelect: () => openBill(b) } : { label: "Note it", icon: CheckCircle2, onSelect: () => note(b) },
    ...(b.noted ? [] : [{ label: "Note a different amount…", icon: Pencil, onSelect: () => openBill(b) }]),
    { type: "separator" as const },
    { label: "Not monthly any more", icon: Repeat2, onSelect: () => end(b) },
  ];
  const when = (b: B) => {
    if (b.noted) return notedOn(dayWord(b.noted.data.date, today));
    const day = billDay(b, month);
    const n = daysBetween(today, day);
    if (b.latest.data.type === "income") return `Usually comes ${shortDate(day, today)}`;
    return n < 0 ? `Was due ${n === -1 ? "yesterday" : shortDate(day, today)}` : n > 14 ? `Due ${shortDate(day, today)}` : `Due ${daysWord(n)}`;
  };
  const late = (b: B) => !b.noted && b.latest.data.type === "expense" && billDay(b, month) < today;

  return (
    <Card data-testid="bills">
      <CardTitle
        title="Monthly bills"
        icon={Repeat}
        sub={bills.length ? (left.length ? `${left.length} to note for ${monthTitle(month)}` : `All noted for ${monthTitle(month)}`) : undefined}
        action={
          fold ? (
            <Button size="xs" variant="ghost" onClick={() => setShowNoted(!showNoted)}>
              {showNoted ? "Hide noted" : `Noted (${noted.length})`}
            </Button>
          ) : undefined
        }
      />
      {bills.length ? (
        <div className="-mx-2 flex flex-col">
          {shown.map((b) => (
            <div key={b.key} data-bill={b.name} onContextMenu={(e) => ctx(e, menu(b))} className="group flex items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-hover">
              <span
                className={clsx(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-[9px]",
                  b.noted ? "bg-[color-mix(in_srgb,var(--c-success)_15%,transparent)] text-success" : late(b) ? "bg-[color-mix(in_srgb,var(--c-warn)_15%,transparent)] text-warn" : "bg-surface2 text-text3 hairline",
                )}
              >
                {b.latest.data.type === "income" ? <ArrowDownLeft size={15} /> : <Receipt size={15} />}
              </span>
              <button type="button" onClick={() => openBill(b)} className="min-w-0 flex-1 text-left" title={b.noted ? "Open this month's entry" : "Note a different amount"}>
                <div className="truncate text-[13px]">{b.name}</div>
                <div className={clsx("truncate text-[11.5px]", late(b) ? "text-warn" : "text-text3")}>{when(b)}</div>
              </button>
              <span className="text-[13px] font-medium tnum">{money(b.noted ? b.noted.data.amount : b.amount, (b.noted || b.latest).data.currency || currency)}</span>
              {!b.noted && (
                <Button size="xs" onClick={() => note(b)} aria-label={`Note ${b.name}`}>
                  Note it
                </Button>
              )}
              <Menu items={() => menu(b)} trigger={(open) => <IconButton icon={MoreHorizontal} label={`More for ${b.name}`} size="sm" onClick={open} />} />
            </div>
          ))}
        </div>
      ) : (
        <Empty compact icon={Repeat} title="No monthly bills" body="Mark an entry “every month” (right-click it) and it shows here each month, ready to note." />
      )}
    </Card>
  );
}
