// Plans (`event` records: a day, maybe a time and a place) in the order the screens list them:
// today's, the rest of this week's, later ones, and past ones (newest first). On a day, a plan with
// no time (all day) comes before the timed ones.
import { addDays } from "./dates";
import type { EventData } from "./kinds";

type P = { id: string; data: EventData; deleted?: unknown };

const byWhen = (a: P, b: P) => a.data.date.localeCompare(b.data.date) || (a.data.time || "").localeCompare(b.data.time || "") || a.data.title.localeCompare(b.data.title);

export function planGroups<T extends P>(events: T[], today: string): { today: T[]; week: T[]; later: T[]; past: T[] } {
  const live = events.filter((e) => !e.deleted && e.data.date).sort(byWhen);
  const weekEnd = addDays(today, 7);
  return {
    today: live.filter((e) => e.data.date === today),
    week: live.filter((e) => e.data.date > today && e.data.date <= weekEnd),
    later: live.filter((e) => e.data.date > weekEnd),
    past: live.filter((e) => e.data.date < today).reverse(),
  };
}

// how long before a plan it rings: the choices the screens offer (minutes; null: it doesn't)
export const PLAN_REMIND: [number | null, string][] = [
  [null, "No reminder"],
  [0, "When it starts"],
  [15, "15 min before"],
  [60, "An hour before"],
  [1440, "A day before"],
];
export const planRemindWord = (min: number | null | undefined) => (min == null ? "" : min === 0 ? "rings when it starts" : min === 1440 ? "rings a day before" : min % 60 === 0 ? `rings ${min / 60} h before` : `rings ${min} min before`);
