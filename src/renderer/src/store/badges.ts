// The small counts beside the pages: what is late, what is for today, questions waiting. Worked out
// once, here, when one of the lists they're made from changes, a question comes or goes, or the day
// turns over; the sidebar and the taskbar badge both read the result.
import { create } from "zustand";
import { afterQuietHours, isoDate, nextOccurrence, daysBetween, dueNudges, laterNudges, nudgeWhen, renewalsDue, dueWords } from "@myapp/core";
import { useRecords } from "./records";
import { useOperator } from "./operator";
import { useSettings } from "./settings";
import { carHeadsUp } from "@/lib/car";
import { warrantyHeadsUp } from "@/lib/things";
import { nudgeSettingsNow } from "@/lib/profile";
import type { BadgeKey } from "@/lib/nav";

export type Badges = Record<BadgeKey, { n: number; tone: "accent" | "danger" | "muted" }>;
// only the lists the counts are made from: a note or a money entry changing doesn't count again
// (or redraw the sidebar)
const KINDS = ["todo", "event", "item", "date", "car", "car_log", "thing", "domain", "server", "word", "nudge", "profile"] as const;

export function countBadges(today: string): Badges {
  const { lists } = useRecords.getState();
  const approvals = useOperator.getState().approvals.length;
  const open = lists.todo.filter((t) => !t.data.done);
  const overdue = open.filter((t) => t.data.due && t.data.due < today).length;
  const dueToday = open.filter((t) => t.data.due === today).length;
  const events = lists.event.filter((e) => e.data.date === today).length;
  const buy = lists.item.filter((i) => !i.data.done && i.data.today && i.data.mode === "store").length;
  const dates = lists.date.filter((d) => daysBetween(today, nextOccurrence(d.data.month, d.data.day, today)) <= 7).length;
  const carN = carHeadsUp(lists.car, lists.car_log, today).length;
  const things = warrantyHeadsUp(lists.thing, today) ? 1 : 0;
  const renewals = renewalsDue({ domain: lists.domain, server: lists.server }, today);
  const words = dueWords(lists.word, today).length;
  const nudges = dueNudges(lists.nudge, Date.now(), nudgeSettingsNow());
  return {
    today: { n: dueToday + events, tone: "muted" },
    overdue: { n: overdue || dueToday, tone: overdue ? "danger" : "muted" },
    buy: { n: buy, tone: "muted" },
    dates: { n: dates, tone: "accent" },
    car: { n: carN, tone: "danger" },
    things: { n: things, tone: "accent" },
    work: { n: renewals.length, tone: renewals.some((r) => r.days < 0) ? "danger" : "accent" },
    interests: { n: words, tone: "muted" },
    approvals: { n: approvals, tone: "danger" },
    nudges: { n: nudges.length, tone: nudges.some((n) => n.data.priority === "high") ? "accent" : "muted" },
  };
}

// when a nudge coming later is due, or quiet hours let it through: null when none is coming
export function nextNudgeAt(now = Date.now()): number | null {
  const settings = nudgeSettingsNow();
  const later = laterNudges(useRecords.getState().lists.nudge, now, settings);
  if (!later.length) return null;
  return Math.min(...later.map((n) => afterQuietHours(nudgeWhen(n), settings.quiet)));
}

export const useBadgeStore = create<{ badges: Badges | null }>(() => ({ badges: null }));

let started = false;
export function startBadges() {
  if (started) return;
  started = true;
  let today = isoDate();
  const watched = () => [...KINDS.map((k) => useRecords.getState().lists[k] as unknown), useOperator.getState().approvals.length, useSettings.getState().nudges];
  // a nudge comes due at its own time, with nothing changing: one wake for the next of them
  let wake: ReturnType<typeof setTimeout> | null = null;
  const armNudge = () => {
    if (wake) clearTimeout(wake);
    const at = nextNudgeAt();
    wake = at == null ? null : setTimeout(count, Math.min(Math.max(1000, at - Date.now() + 200), 86400000));
  };
  let last = watched();
  const count = () => {
    const next = countBadges(today);
    const cur = useBadgeStore.getState().badges;
    if (!cur || JSON.stringify(cur) !== JSON.stringify(next)) useBadgeStore.setState({ badges: next });
    armNudge();
  };
  const maybe = () => {
    const now = watched();
    if (now.some((x, i) => x !== last[i])) {
      last = now;
      count();
    }
  };
  useRecords.subscribe(maybe);
  useOperator.subscribe(maybe);
  useSettings.subscribe(maybe);
  // past midnight, "today" is another day: one wake a day (the taskbar badge shows even with the
  // window hidden)
  const midnight = () => {
    const n = new Date();
    const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5).getTime();
    setTimeout(() => {
      today = isoDate();
      count();
      midnight();
    }, next - n.getTime());
  };
  midnight();
  count();
}

// (startBadges runs with the shell; until then, worked out on the spot)
export function useBadges(): Badges {
  return useBadgeStore((s) => s.badges) || countBadges(isoDate());
}
