// What should ring, worked out from the records: the same list the phone schedules (reminders,
// events before they start, timed to-dos, birthdays and anniversaries, the car's papers and service,
// warranties ending, domains and servers, monthly bills, and money you lent coming back). The main
// process shows them at the right time, even with the window closed.
import { addDays, billsDue, currentPapers, groupNumber, isoDate, money, nextOccurrence, nudgeAlerts, owedSummary, PAPER_REMIND, parseDate, pruneSent, RENEW_REMIND, toEpoch, WARRANTY_REMIND, yearsAt } from "@myapp/core";
import type { Alert } from "@shared/ipc";
import { useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";
import { nudgeSettingsNow } from "./profile";
import { dateHref, openTarget } from "@/lib/nudges";
import { bridge } from "@/lib/bridge";

const HORIZON_MS = 60 * 86400000;
const MAX = 120;
const DATE_HOUR = 9; // dates remind at 09:00


const label = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

// Everything that should ring between now and the horizon, soonest first.
export function upcomingAlerts(now = Date.now()): Alert[] {
  const { lists, byId } = useRecords.getState();
  const out: Alert[] = [];
  const within = (at: number) => at > now + 5000 && at < now + HORIZON_MS;
  for (const r of lists.reminder) if (!r.data.done && within(r.data.at)) out.push({ at: r.data.at, title: "Reminder", body: r.data.text, url: "/todos" });
  for (const e of lists.event) {
    if (!e.data.time || e.data.remind_min == null) continue;
    const start = toEpoch(e.data.date, e.data.time);
    const at = start - e.data.remind_min * 60000;
    if (within(at)) out.push({ at, title: e.data.title, body: e.data.remind_min ? `Starts at ${e.data.time}${e.data.place ? ` · ${e.data.place}` : ""}` : "Starting now", url: "/calendar" });
  }
  for (const t of lists.todo) {
    if (t.data.done || !t.data.due || !t.data.time) continue;
    const at = toEpoch(t.data.due, t.data.time);
    if (within(at)) out.push({ at, title: "To-do", body: t.data.title, url: "/todos" });
  }
  const today = isoDate(new Date(now));
  for (const d of lists.date) {
    const next = nextOccurrence(d.data.month, d.data.day, today);
    const person = d.data.person_id ? byId[d.data.person_id] : null;
    const who = person && !person.deleted ? (person.data as any).name : "";
    const years = yearsAt(d.data.year, next);
    const what = `${d.data.title}${years && years > 0 ? ` (${years}${d.data.kind === "birthday" ? "" : " years"})` : ""}`;
    for (const before of d.data.remind || [7, 1, 0]) {
      const day = parseDate(next);
      day.setDate(day.getDate() - before);
      day.setHours(DATE_HOUR, 0, 0, 0);
      if (within(day.getTime())) out.push({ at: day.getTime(), title: `${what} ${label(before)}`, body: who ? `For ${who}` : "Coming up", url: dateHref(d) });
    }
  }
  // My car: each paper's latest renewal rings before it expires; a service rings before its date
  const at9 = (date: string) => {
    const day = parseDate(date);
    day.setHours(DATE_HOUR, 0, 0, 0);
    return day.getTime();
  };
  for (const car of lists.car) {
    const logs = lists.car_log.filter((l) => l.data.car_id === car.id);
    for (const p of currentPapers(logs)) {
      if (!p.data.next_date) continue;
      for (const before of p.data.remind || PAPER_REMIND) {
        const at = at9(addDays(p.data.next_date, -before));
        if (within(at)) out.push({ at, title: `${p.data.title || "Papers"} ${before === 0 ? "expires today" : `expires ${label(before)}`}`, body: `${car.data.name}${car.data.plate ? ` · ${car.data.plate}` : ""}: renew it and add the new date`, url: "/car" });
      }
    }
    const next = logs.filter((l) => l.data.type === "service" && l.data.next_date).sort((a, b) => b.data.date.localeCompare(a.data.date))[0];
    if (next?.data.next_date) {
      for (const before of [7, 1, 0]) {
        const at = at9(addDays(next.data.next_date, -before));
        if (within(at)) out.push({ at, title: `Service due ${label(before)}`, body: `${car.data.name}${next.data.next_km ? ` · or at ${groupNumber(next.data.next_km)} km` : ""}`, url: "/car" });
      }
    }
  }
  // My things: a warranty ending, on the days before chosen for it (a month and a week by default)
  for (const t of lists.thing) {
    if (t.data.gone || !t.data.warranty_until) continue;
    for (const before of t.data.remind || WARRANTY_REMIND) {
      const at = at9(addDays(t.data.warranty_until, -before));
      if (within(at)) out.push({ at, title: `Warranty on ${t.data.name} ends ${label(before)}`, body: "Claim anything that's wrong with it before then", url: "/things" });
    }
  }
  // Work: a domain expiring (unless it renews by itself) and a server's bill
  for (const d of lists.domain) {
    if (d.data.gone || d.data.auto_renew || !d.data.expires_on) continue;
    for (const before of d.data.remind || RENEW_REMIND) {
      const at = at9(addDays(d.data.expires_on, -before));
      if (within(at)) out.push({ at, title: `${d.data.name} ${before === 0 ? "expires today" : `expires ${label(before)}`}`, body: d.data.registrar ? `Renew it at ${d.data.registrar}` : "Renew it before it lapses", url: "/work?tab=domains" });
    }
  }
  for (const s of lists.server) {
    if (s.data.gone || !s.data.renews_on) continue;
    for (const before of s.data.remind || [7]) {
      const at = at9(addDays(s.data.renews_on, -before));
      if (within(at)) out.push({ at, title: `${s.data.name}'s bill is due ${label(before)}`, body: s.data.provider ? `At ${s.data.provider}` : "The server's next bill", url: "/work?tab=servers" });
    }
  }
  // Monthly bills: the day before and the day itself, until this month's is noted
  const currency = useSettings.getState().currency;
  for (const b of billsDue(lists.money, today, { ahead: 60, late: 0 })) {
    for (const before of [1, 0]) {
      const at = at9(addDays(b.due, -before));
      if (within(at)) out.push({ at, title: `${b.name} due ${label(before)}`, body: `${money(b.amount, b.latest.data.currency || currency)} · note it in Money once it's paid`, url: "/money" });
    }
  }
  // Money you lent: the day before and the day it's due back (only while something is still owed)
  for (const o of lists.owed) {
    if (o.data.type !== "loan" || o.data.closed || !o.data.due) continue;
    const left = owedSummary(o).left;
    if (!(left > 0)) continue;
    for (const before of [1, 0]) {
      const at = at9(addDays(o.data.due, -before));
      if (within(at)) out.push({ at, title: `${o.data.who} pays you back ${label(before)}`, body: `${money(left, o.data.currency || currency)} still with them`, url: `/owed/${o.id}` });
    }
  }
  return out
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX)
    .map((a) => ({ ...a, key: `${a.at}|${a.title}` }));
}


// Nudges ring too (core's nudgeAlerts): at their time, out of quiet hours, at most the day's cap,
// each once. What this computer has rung or handed to the main process is kept in the records' meta
// (nudge_sent: alert key -> when), so a nudge that came in late from another device rings now, one
// already rung never rings again, and the cap counts across restarts. One whose time has passed is
// sent with that time; the main process shows it on its next tick.
export function nudgeAlertList(now = Date.now()): Alert[] {
  const st = useRecords.getState();
  let sent: Record<string, number> = {};
  try {
    sent = JSON.parse(st.meta.nudge_sent || "{}") || {};
  } catch {
    sent = {};
  }
  sent = pruneSent(sent, now);
  // handed over but not rung yet: worked out again now (it may be done, snoozed or dismissed)
  for (const k of Object.keys(sent)) if (sent[k] > now) delete sent[k];
  const out: Alert[] = [];
  for (const a of nudgeAlerts(st.lists.nudge, now, nudgeSettingsNow(), sent)) {
    const rec = st.lists.nudge.find((n) => n.id === a.id);
    out.push({ at: Math.max(a.at, now), title: a.title, body: a.body, url: (rec && openTarget(rec)) || "/nudges", key: `nudge:${a.key}` });
    sent[a.key] = Math.max(a.at, now);
  }
  const next = JSON.stringify(sent);
  if (next !== (st.meta.nudge_sent || "{}")) st.setMeta("nudge_sent", next);
  return out;
}

// the kinds what rings is made from (above, and what a nudge opens: it may be about anything, but
// only whether that record is still there changes its link, which a change to it re-checks)
// (the profile too: nudges keep to quiet hours that can follow your day)
export const ALERT_KINDS = ["reminder", "event", "todo", "date", "person", "car", "car_log", "thing", "domain", "server", "money", "owed", "nudge", "profile"] as const;
const watched = () => {
  const lists = useRecords.getState().lists;
  return ALERT_KINDS.map((k) => lists[k] as unknown[]);
};

// sends the list to the main process when the records it's made from change (a moment later,
// once), and only when it differs from the list it sent last
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let sent = "";
export function scheduleAlerts(ms = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const list = [...upcomingAlerts(), ...nudgeAlertList()];
    const key = JSON.stringify(list);
    if (key === sent) return;
    sent = key;
    void bridge.reminders.schedule(list);
  }, ms);
}
export function startAlerts() {
  if (started) return;
  started = true;
  let last = watched();
  useRecords.subscribe(() => {
    const now = watched();
    if (now.some((l, i) => l !== last[i])) {
      last = now;
      scheduleAlerts();
    }
  });
  // what nudges ring follows their settings
  let nudges = useSettings.getState().nudges;
  useSettings.subscribe((s) => {
    if (s.nudges !== nudges) {
      nudges = s.nudges;
      scheduleAlerts();
    }
  });
  // the horizon moves on: look again every hour
  setInterval(() => scheduleAlerts(0), 3600000);
  scheduleAlerts(500);
}
