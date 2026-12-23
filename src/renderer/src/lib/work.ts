// Saving and removing Work, and the figures its page draws. A payment can also be income in
// Money (Freelance), linked by money_id like My car's log: changing it changes the income, taking
// it out of Money or removing it removes that too, and Undo brings both back. Removing a project
// takes its log with it. (The phone's lib/work.ts does the same.)
import { addMonths, daysWord, isoDate, minutesInWords, renewalsDue, weeklyMinutes, type MoneyData, type Rec, type WeekHours, type WorkLogData } from "@myapp/core";
export { minutesShort } from "@myapp/core";
import type { RunningTimer } from "@shared/ipc";
import { edit, useUI } from "@/store/ui";
import { toast } from "@/components/ui/Toast";
import { useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";
import { MONTHS_SHORT } from "./format";

const live = (id: string | null | undefined) => {
  const r = id ? (useRecords.getState().byId[id] as Rec | undefined) : undefined;
  return r && !r.deleted ? r : undefined;
};

export function saveWorkLog(rec: Rec<"work_log"> | null, data: WorkLogData, inMoney: boolean, projectName: string): string {
  const s = useRecords.getState();
  let money_id = rec?.data.money_id ?? null;
  const linked = live(money_id) as Rec<"money"> | undefined;
  const amount = data.type === "payment" && data.amount && data.amount > 0 ? data.amount : null;
  // paid in what the project is priced in: 500 dollars never go into Money as 500 rupees
  const project = live(data.project_id) as Rec<"project"> | undefined;
  if (inMoney && amount) {
    const m: MoneyData = {
      type: "income",
      amount,
      currency: linked ? linked.data.currency : project?.data.currency || useSettings.getState().currency,
      category: "Freelance",
      note: [projectName, data.note].filter(Boolean).join(" · "),
      date: data.date,
      account: linked ? linked.data.account : "bank",
      recurring: null,
    };
    if (linked) s.update<"money">(linked.id, m);
    else money_id = s.create("money", m).id;
  } else if (linked) {
    s.remove(linked.id);
    money_id = null;
  } else money_id = null;
  const full: WorkLogData = { ...data, money_id };
  if (rec) {
    s.update<"work_log">(rec.id, full);
    return rec.id;
  }
  return s.create("work_log", full).id;
}

// remove records (and the Money entries they saved); returns what puts them all back
function removeAll(recs: Rec[]): () => void {
  const s = useRecords.getState();
  const gone: Rec[] = [];
  for (const r of recs) {
    if (r.deleted) continue;
    const m = live((r.data as { money_id?: string | null }).money_id);
    s.remove(r.id);
    gone.push(r);
    if (m) {
      s.remove(m.id);
      gone.push(m);
    }
  }
  return () => {
    for (const r of gone) useRecords.getState().restore(r);
  };
}

export const removeWorkLog = (rec: Rec<"work_log">) => removeAll([rec]);
export const removeProject = (rec: Rec<"project">) => removeAll([rec, ...(useRecords.getState().lists.work_log as Rec<"work_log">[]).filter((l) => l.data.project_id === rec.id)]);

// a domain renewed: a year on from when it expires (or from today, if that's already past)
export const renewedUntil = (expires: string | null | undefined, today = isoDate(), years = 1) => addMonths(expires && expires > today ? expires : today, 12 * years);

// the renewal coming up soonest, in words (Today, the sidebar)
export function workHeadsUp(domains: Rec<"domain">[], servers: Rec<"server">[], today = isoDate()): string | null {
  const r = renewalsDue({ domain: domains, server: servers }, today)[0];
  if (!r) return null;
  return r.days < 0 ? `${r.name} ${r.kind === "domain" ? "expired" : "renewal was due"} ${daysWord(r.days)}` : `${r.name} ${r.kind === "domain" ? "expires" : "renews"} ${daysWord(r.days)}`;
}

// hours worked each week (Monday on) for the last `weeks` weeks, oldest first, split into billable
// and not, for the column chart
export function weeklyHours(logs: { data: WorkLogData }[], today: string, weeks = 8): WeekColumn[] {
  return weekColumns(weeklyMinutes(logs, today, weeks));
}
export type WeekColumn = { key: string; label: string; values: { billable: number; other: number } };
const hours = (m: number) => Math.round(m / 6) / 10;
export const weekColumns = (list: WeekHours[]): WeekColumn[] => list.map((w) => ({ key: w.week, label: `${Number(w.week.slice(8, 10))} ${MONTHS_SHORT[Number(w.week.slice(5, 7)) - 1]}`, values: { billable: hours(w.billable), other: hours(w.other) } }));

// A duration typed the way people type it: "90", "45m", "1h", "1h 30", "1:30", "1.5h", "2 hours" →
// minutes (null when it isn't one).
export function parseMinutes(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/,/g, ".");
  if (!s) return null;
  let m = s.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = s.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes)?)?$/);
  if (m) return Math.round(Number(m[1]) * 60) + (m[2] ? Number(m[2]) : 0);
  m = s.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)?$/);
  if (m) return Number(m[1]);
  return null;
}

// The project timer: starting it marks the project active; stopping it gives the minutes to log
// (to the nearest 5, at least 1) and opens the time form with them, so you can say what you did.
export function startTimer(p: Rec<"project">, at = Date.now()) {
  useRecords.getState().update<"project">(p.id, { timer_from: at, status: p.data.status === "idea" || p.data.status === "paused" ? "active" : p.data.status });
}
export const timerMinutes = (from: number, at: number) => {
  const m = Math.max(1, Math.round((at - from) / 60000));
  return Math.round(m / 5) * 5 || m;
};
export function stopTimer(p: Rec<"project">, at = Date.now()): number {
  const from = typeof p.data.timer_from === "number" ? p.data.timer_from : at;
  useRecords.getState().update<"project">(p.id, { timer_from: null });
  return timerMinutes(from, at);
}
// the timers running now, the one started last first (the title bar, the tray)
export const runningTimers = (projects: Rec<"project">[]): RunningTimer[] =>
  projects
    .filter((p) => !p.deleted && typeof p.data.timer_from === "number" && p.data.timer_from > 0)
    .sort((a, b) => b.data.timer_from! - a.data.timer_from!)
    .map((p) => ({ id: p.id, name: p.data.name, from: p.data.timer_from! }));

// Stop the timer and open "Log time" with its minutes. Closing that form without saving would lose
// the time, so then it says so and offers to let the timer run on from when it was started.
export function stopAndLog(id: string) {
  const p = live(id) as Rec<"project"> | undefined;
  const from = p?.data.timer_from;
  if (!p || typeof from !== "number") return void toast("That timer isn't running any more");
  const minutes = stopTimer(p);
  const had = new Set(useRecords.getState().lists.work_log.map((l) => l.id));
  edit("work_log", null, { type: "time", project_id: p.id, minutes });
  const form = useUI.getState().editing;
  const off = useUI.subscribe((s) => {
    if (s.editing === form) return;
    off();
    if (useRecords.getState().lists.work_log.some((l) => !had.has(l.id) && l.data.type === "time")) return;
    toast(`${minutesInWords(minutes)} on ${p.data.name} not logged`, {
      ms: 12000,
      action: { label: "Keep the timer going", run: () => live(id) && useRecords.getState().update<"project">(id, { timer_from: from }) },
    });
  });
}

// "00:42:07" for a running timer
export const elapsed = (from: number, at: number) => {
  const s = Math.max(0, Math.floor((at - from) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
};
