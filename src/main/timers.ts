// The work timers running now, as the tray shows them. The screens send the list when it changes;
// it's checked here like anything a page sends. It says since when each has run, not for how long,
// so the menu stays true without being built again every minute.
import type { RunningTimer } from "@shared/ipc";

export const MAX_TIMERS = 3;

export function cleanTimers(input: unknown, now = Date.now()): RunningTimer[] {
  if (!Array.isArray(input)) return [];
  const out: RunningTimer[] = [];
  for (const t of input) {
    if (!t || typeof t.id !== "string" || !/^[\w-]{1,64}$/.test(t.id)) continue;
    if (typeof t.from !== "number" || !(t.from > 0) || t.from > now + 86400000) continue;
    const name = String(t.name || "").replace(/\s+/g, " ").trim().slice(0, 60);
    out.push({ id: t.id, name: name || "a project", from: t.from });
    if (out.length === MAX_TIMERS) break;
  }
  return out;
}

const clock = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
// "since 10:24", or "since Tue 22 Dec, 10:24" when it was started another day
export function sinceWord(from: number, now = Date.now()): string {
  const d = new Date(from);
  const day = d.toDateString() === new Date(now).toDateString() ? "" : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, `;
  return `since ${day}${clock(d)}`;
}
export const timerLine = (t: RunningTimer, now = Date.now()) => `Timer on ${t.name} ${sinceWord(t.from, now)}`;
// in a menu a single & underlines the next letter; two are one &
export const menuText = (s: string) => s.replace(/&/g, "&&");
