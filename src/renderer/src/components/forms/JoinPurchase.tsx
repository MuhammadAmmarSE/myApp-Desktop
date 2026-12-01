// Something on the list was bought with a purchase you already noted (the mint you picked up with
// the vegetables): pick that purchase and it joins it, bought, with no price of its own. What you
// paid stays as it is, so nothing more comes off their money (or yours). For a hisaab's thing, the
// purchases on that hisaab; for your own, your recent ones from the list. The same as the phone's.
import { useMemo } from "react";
import { ShoppingBasket } from "lucide-react";
import { isoDate, itemLabel, itemsOfMoney, purchasesFor, type Rec } from "@myapp/core";
import { Button, toast } from "@/components/ui";
import { useList, useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";
import { addToPurchase } from "@/lib/purchase";
import { dayWord, money } from "@/lib/format";
import { Form } from "./kit";

export function JoinPurchaseForm({ rec, close }: { rec: Rec<"item"> | null; close: () => void }) {
  const items = useList("item");
  const money$ = useList("money");
  const funds = useList("fund");
  const currency = useSettings((s) => s.currency);
  // the item as it is now
  const it = useRecords((s) => (rec ? (s.byId[rec.id] as Rec<"item"> | undefined) : undefined));
  const today = isoDate();
  const list = useMemo(() => (it && !it.deleted ? purchasesFor(it, money$, items, { today }) : []), [it, money$, items, today]);
  const fund = it?.data.fund_id ? funds.find((f) => f.id === it.data.fund_id) : undefined;
  const who = fund?.data.from || "them";
  const label = it ? itemLabel(it) : "it";
  const pick = (m: (typeof list)[number]) => {
    if (!it) return;
    const undo = addToPurchase(it, m.id);
    if (!undo) return void toast.error("That purchase isn't here any more");
    close();
    toast.undo(`${label} added to ${m.data.note || m.data.category} · ${money(m.data.amount, m.data.currency || currency)} stays as it is`, undo);
  };
  return (
    <Form
      footer={
        <>
          <div className="flex-1" />
          <Button onClick={close}>Cancel</Button>
        </>
      }
    >
      <div className="text-[12.5px] text-text2">
        Bought {label} with something you already noted? Pick it: {label} joins it as bought, and what you paid stays as it is{fund ? `, so nothing more comes off ${who}'s money` : ""}.
      </div>
      {list.length ? (
        <div className="flex flex-col overflow-hidden rounded-[12px] bg-surface2 hairline" data-testid="join-purchases">
          {list.map((m, n) => {
            const d = m.data;
            const name = d.note || d.category;
            const count = itemsOfMoney(m.id, items).length;
            const detail = [dayWord(d.date), count > 1 ? `${count} things` : count ? "1 thing from the list" : d.note ? d.category : ""].filter(Boolean).join(" · ");
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => pick(m)}
                aria-label={`Add to ${name}, ${money(d.amount, d.currency || currency)}, ${dayWord(d.date)}`}
                className={`flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-hover ${n ? "border-t border-line" : ""}`}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-accent-soft text-accent-text">
                  <ShoppingBasket size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{name}</span>
                  <span className="block truncate text-[11.5px] text-text3">{detail}</span>
                </span>
                <span className="text-[13px] font-medium tnum">{money(d.amount, d.currency || currency)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="text-[12.5px] text-text3">{fund ? `Nothing bought with ${who}'s money yet to add it to.` : "Nothing from your lists bought in the last two weeks to add it to."}</div>
      )}
    </Form>
  );
}
