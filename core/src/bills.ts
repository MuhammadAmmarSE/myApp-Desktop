// Monthly bills. An entry in Money marked "every month" stands for the bill: its note (or its
// category, with no note) is its name, and its day of the month is when it falls. Whether a month's
// is paid is whether it has been noted that month, so a bill can be told from one you've dealt
// with, and one whose day has gone by with nothing noted is worth asking about. One place works
// this out for Today, the briefing, nudges, notifications and Money on both apps.
import { addDays, daysBetween } from "./dates";
import { ownMoney } from "./funds";
import type { MoneyData } from "./kinds";
import { addMonths } from "./things";

type M = { id: string; data: MoneyData; deleted?: unknown; created_at?: number };

export interface Bill<T extends M = M> {
  key: string; // the same bill, month after month
  name: string;
  latest: T; // the newest entry marked "every month": its amount is what to expect
  noted: T | null; // the month's own entry, once there is one
  marked: T[]; // every entry marked monthly: ending the bill takes the mark off them all
  amount: number;
}

// How long after its day an un-noted bill is still brought up. Past that it is only listed on
// Money: someone who marked an entry once and never notes the next ones isn't asked for ever.
export const BILL_LATE_DAYS = 7;

export const billName = (d: Pick<MoneyData, "note" | "category">) => (d.note || d.category || "").trim();
const keyOf = (d: MoneyData) => `${d.type}|${billName(d).toLowerCase()}`;
const month = (date: string) => date.slice(0, 7);

// is this entry one of the bill's? With a note, the same note; with none, the category alone is
// too wide ("Food"), so it has to be marked monthly too, or cost the same
const isOf = (key: string, latest: MoneyData, d: MoneyData) => keyOf(d) === key && (!!(d.note || "").trim() || d.recurring === "monthly" || d.amount === latest.amount);

function grouped<T extends M>(money: T[], upTo?: string): Map<string, { latest: T; entries: T[] }> {
  const out = new Map<string, { latest: T; entries: T[] }>();
  const own = ownMoney(money).filter((r) => !r.deleted);
  for (const r of own) {
    if (r.data.recurring !== "monthly" || (upTo && month(r.data.date) > upTo)) continue;
    const key = keyOf(r.data);
    const was = out.get(key);
    if (!was) out.set(key, { latest: r, entries: [] });
    else if (r.data.date > was.latest.data.date) was.latest = r;
  }
  if (out.size)
    for (const r of own) {
      const key = keyOf(r.data);
      const b = out.get(key);
      if (b && isOf(key, b.latest.data, r.data)) b.entries.push(r);
    }
  return out;
}

// The day of the month a bill usually falls on: the commonest of its last three monthly entries,
// so one paid two days late doesn't move it; the newest when they all differ.
function usualDay(entries: M[]): number {
  const days = entries
    .filter((r) => r.data.recurring === "monthly")
    .sort((a, b) => b.data.date.localeCompare(a.data.date))
    .slice(0, 3)
    .map((r) => Number(r.data.date.slice(8, 10)));
  return days.find((d, i) => days.indexOf(d) !== i) ?? days[0] ?? 1;
}

// that day in a month (the 31st is the last day of a shorter one)
const dayIn = (m: string, day: number) => {
  const last = Number(addDays(addMonths(`${m}-01`, 1), -1).slice(8, 10));
  return `${m}-${String(Math.min(day, last)).padStart(2, "0")}`;
};

// Every bill a month has, and whether it's been noted: the ones still to note first, then the
// biggest. Income that comes every month (a salary) is in it too, as type income.
export function monthlyBills<T extends M>(money: T[], m: string): Bill<T>[] {
  return [...grouped(money, m).entries()]
    .map(([key, b]) => ({ key, name: billName(b.latest.data), latest: b.latest, noted: b.entries.find((r) => month(r.data.date) === m) || null, marked: b.entries.filter((r) => r.data.recurring === "monthly"), amount: b.latest.data.amount }))
    .sort((a, b) => Number(!!a.noted) - Number(!!b.noted) || b.amount - a.amount || a.name.localeCompare(b.name));
}

// the day a bill falls on in a month: the same day as last time (the 31st becomes the 30th)
export const billDay = (bill: { latest: M }, m: string) => dayIn(m, Number(bill.latest.data.date.slice(8, 10)));

export interface BillDue<T extends M = M> {
  key: string;
  name: string;
  latest: T;
  amount: number;
  due: string; // YYYY-MM-DD
  days: number; // to it; below zero when its day has gone by with nothing noted
}

// Bills (not income) falling due within `ahead` days, and ones whose day passed in the last `late`
// with nothing noted since, soonest first. An entry a few days before its day is that month's,
// paid early; an entry dated ahead of today is when it falls.
export function billsDue<T extends M>(money: T[], today: string, opts: { ahead?: number; late?: number } = {}): BillDue<T>[] {
  const ahead = opts.ahead ?? 7;
  const late = opts.late ?? BILL_LATE_DAYS;
  const out: BillDue<T>[] = [];
  for (const [key, b] of grouped(money)) {
    if (b.latest.data.type !== "expense") continue;
    let due = b.latest.data.date;
    if (due <= today) {
      const day = usualDay(b.entries);
      const paid = b.entries.reduce((d, r) => (r.data.date > d ? r.data.date : d), due);
      let m = month(addMonths(`${month(paid)}-01`, 1));
      while (daysBetween(paid, dayIn(m, day)) < 10 || dayIn(m, day) < addDays(today, -late)) m = month(addMonths(`${m}-01`, 1));
      due = dayIn(m, day);
    }
    const days = daysBetween(today, due);
    if (days > ahead) continue;
    out.push({ key, name: billName(b.latest.data), latest: b.latest, amount: b.latest.data.amount, due, days });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || b.amount - a.amount || a.name.localeCompare(b.name));
}

// This month's entry for a bill, ready to save: the same as last time, on its day, or today when
// that's still to come (you're noting it because it's paid).
export function billEntry(bill: { latest: M }, m: string, today: string): MoneyData {
  const day = billDay(bill, m);
  return Object.assign({}, bill.latest.data, { date: m === month(today) && day > today ? today : day });
}

// the entries to unmark when the bill `entry` belongs to has ended (it, and the months before it)
export const billMarks = <T extends M>(money: T[], entry: T): T[] => {
  const key = keyOf(entry.data);
  return money.filter((r) => !r.deleted && r.data.recurring === "monthly" && keyOf(r.data) === key);
};
