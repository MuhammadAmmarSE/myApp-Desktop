// What needs attention, from every part of the app, in one ranked list: Today on the phone and the
// computer shows its first few, and the assistant's briefing reads the same list, so "what should
// I focus on?" has one answer everywhere. Each part says when its thing is due and how much missing
// it costs; one score puts them in order, so a birthday never comes before an overdue bill and
// practice only shows on a light day. Pure: give it records and the day, get the list.
import { currentPapers, latestOdometer, paperStatus, serviceDue } from "./car";
import { daysBetween, isoDate, isoTime, nextOccurrence, yearsAt } from "./dates";
import { groupNumber, money, plural } from "./format";
import { fundSummary } from "./funds";
import type { CarData, CarLogData, DateData, DomainData, EventData, FundData, InterestData, ItemData, MoneyData, NoteData, OwedData, PersonData, PracticeData, ProjectData, ReminderData, ServerData, ThingData, TodoData, WordData, WorkLogData } from "./kinds";
import { owedSummary } from "./owed";
import { addMonths, warrantyStatus } from "./things";
import { moneyPace } from "./today";
import { dueWords } from "./interests";
import { projectOwed, renewalsDue } from "./work";

type R<D> = { id: string; data: D; deleted?: unknown; created_at?: number };

export type AttentionArea = "todo" | "bill" | "renewal" | "car" | "thing" | "date" | "project" | "work" | "timer" | "loan" | "hisaab" | "practice" | "words" | "inbox" | "spending";

// Where an item leads. Each app turns it into its own route (the phone's /car, the computer's #/car).
export interface AttentionOpen {
  to: "todos" | "money" | "work" | "project" | "car" | "things" | "dates" | "owed" | "fund" | "interests" | "review" | "notes" | "plans" | "lists" | "nudges";
  id?: string;
  tab?: string; // work: "domains" or "servers"; todos: "late"
}

export interface AttentionItem {
  key: string; // stable while the reason holds: area and record
  area: AttentionArea;
  title: string; // reads on its own: "example.com expires in 5 days"
  detail?: string; // a second, quieter part: an amount, the car's name
  days: number | null; // until it's due (negative: late); null when it has no day
  tone: "danger" | "warn" | "accent" | "success";
  score: number; // higher first
  ids: string[]; // the records it's about
  open: AttentionOpen;
  learning?: boolean; // practice and words: left out on a busy day
}

export interface AttentionWorld {
  todo?: R<TodoData>[];
  money?: R<MoneyData>[];
  date?: R<DateData>[];
  person?: R<PersonData>[];
  event?: R<EventData>[];
  reminder?: R<ReminderData>[];
  car?: R<CarData>[];
  car_log?: R<CarLogData>[];
  thing?: R<ThingData>[];
  domain?: R<DomainData>[];
  server?: R<ServerData>[];
  owed?: R<OwedData>[];
  fund?: R<FundData>[];
  item?: R<ItemData>[];
  project?: R<ProjectData>[];
  work_log?: R<WorkLogData>[];
  interest?: R<InterestData>[];
  practice?: R<PracticeData>[];
  word?: R<WordData>[];
  note?: R<NoteData>[];
}

export interface AttentionOptions {
  today: string; // YYYY-MM-DD, local
  now: number; // epoch ms
  time?: string; // HH:mm, local: the owner's clock (the server's may be in another zone); from now by default
  currency: string;
  online?: boolean; // notes waiting for the AI only count when it can be reached (default true)
  skip?: string[]; // records something else is already showing (the nudge card): left out
}

export interface Attention {
  items: AttentionItem[];
  busy: boolean; // a full day: practice and words wait
  held: number; // how many learning items waited because of it
}

// How close: late counts most, then today, tomorrow, this week…; no day at all counts little.
export function urgency(days: number | null): number {
  if (days === null) return 20;
  if (days < 0) return 100 + Math.min(20, -days);
  if (days === 0) return 90;
  if (days === 1) return 75;
  if (days <= 3) return 60;
  if (days <= 7) return 45;
  if (days <= 14) return 30;
  if (days <= 30) return 18;
  return 8;
}

// How much missing it costs. A bill or a domain left to lapse costs real money or a site; a
// birthday matters to people; a warranty or practice can wait a little.
export const ATTENTION_WEIGHT: Record<AttentionArea, number> = {
  bill: 1,
  renewal: 1,
  car: 1,
  todo: 0.9,
  project: 0.85,
  date: 0.75,
  loan: 0.7,
  timer: 0.6,
  work: 0.6,
  thing: 0.6,
  inbox: 0.5,
  hisaab: 0.45,
  spending: 0.4,
  practice: 0.35,
  words: 0.3,
};

const LEARNING = new Set<AttentionArea>(["practice", "words"]);
const live = <T extends { deleted?: unknown }>(list: T[] | undefined): T[] => (list || []).filter((r) => !r.deleted);
const lateWord = (days: number) => (days === -1 ? "1 day late" : `${-days} days late`);
const inWord = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);
const agoWord = (days: number) => (days === -1 ? "yesterday" : `${-days} days ago`);
const toneFor = (days: number | null, soft = false): AttentionItem["tone"] => (days !== null && days < 0 ? "danger" : days !== null && days <= 1 && !soft ? "warn" : soft ? "accent" : "warn");

export function attention(world: AttentionWorld, opts: AttentionOptions): Attention {
  const { today, now, currency } = opts;
  const out: AttentionItem[] = [];
  const add = (it: Omit<AttentionItem, "score" | "tone"> & { tone?: AttentionItem["tone"]; boost?: number }) => {
    const { boost = 0, ...rest } = it;
    out.push({ tone: toneFor(it.days), ...rest, score: Math.round((urgency(it.days) * ATTENTION_WEIGHT[it.area] + boost) * 10) / 10, learning: LEARNING.has(it.area) || undefined });
  };

  // to-dos past their day: each one when there are one or two, one line for more
  const late = live(world.todo)
    .filter((t) => !t.data.done && t.data.due && t.data.due < today)
    .sort((a, b) => a.data.due!.localeCompare(b.data.due!) || (a.data.priority === "high" ? -1 : 0) - (b.data.priority === "high" ? -1 : 0));
  if (late.length > 2) {
    const worst = daysBetween(today, late[0].data.due!);
    add({ key: "todo:late", area: "todo", title: `${late.length} to-dos are overdue`, detail: late.slice(0, 3).map((t) => t.data.title).join(", "), days: worst, ids: late.map((t) => t.id), open: { to: "todos", tab: "late" }, boost: 5 });
  } else
    for (const t of late) {
      const days = daysBetween(today, t.data.due!);
      add({ key: `todo:${t.id}`, area: "todo", title: t.data.title, detail: lateWord(days), days, ids: [t.id], open: { to: "todos", tab: "late" }, boost: t.data.priority === "high" ? 10 : 0 });
    }

  // monthly bills coming due this week: the newest entry of each bill says when the next one falls
  const bills = new Map<string, R<MoneyData>>();
  for (const m of live(world.money)) {
    if (m.data.recurring !== "monthly" || m.data.type !== "expense" || m.data.paid_from || (m.data.currency || currency) !== currency) continue;
    const name = (m.data.note || m.data.category || "").trim().toLowerCase();
    const prev = bills.get(name);
    if (!prev || m.data.date > prev.data.date) bills.set(name, m);
  }
  for (const m of bills.values()) {
    let next = m.data.date > today ? m.data.date : addMonths(m.data.date, 1);
    while (next < today) next = addMonths(next, 1);
    const days = daysBetween(today, next);
    if (days > 7) continue;
    add({ key: `bill:${m.id}:${next}`, area: "bill", title: `${m.data.note || m.data.category} bill due ${inWord(days)}`, detail: money(m.data.amount, m.data.currency || currency), days, ids: [m.id], open: { to: "money" } });
  }

  // domains and servers: a lapsed domain takes a site down
  for (const r of renewalsDue({ domain: live(world.domain), server: live(world.server) }, today, 30)) {
    const title = r.kind === "domain" ? (r.days < 0 ? `${r.name} expired ${agoWord(r.days)}` : `${r.name} expires ${inWord(r.days)}`) : r.days < 0 ? `${r.name}'s bill was due ${agoWord(r.days)}` : `${r.name}'s bill is due ${inWord(r.days)}`;
    const rec = r.kind === "domain" ? live(world.domain).find((d) => d.id === r.id) : live(world.server).find((s) => s.id === r.id);
    const cost = rec && typeof (rec.data as any).cost === "number" && (rec.data as any).cost > 0 ? money((rec.data as any).cost, (rec.data as any).currency || currency) : undefined;
    add({ key: `renewal:${r.id}:${r.date}`, area: "renewal", title, detail: cost, days: r.days, ids: [r.id], open: { to: "work", tab: r.kind === "domain" ? "domains" : "servers" } });
  }

  // the car: papers expired or ending within a month, a service due
  const logs = live(world.car_log);
  for (const car of live(world.car)) {
    const mine = logs.filter((l) => l.data.car_id === car.id || (!l.data.car_id && live(world.car).length === 1));
    for (const p of currentPapers(mine)) {
      const s = paperStatus(p.data, today);
      if ((s.state !== "expired" && s.state !== "soon") || s.days === null) continue;
      const what = p.data.title || "Papers";
      add({ key: `car:${p.id}:${p.data.next_date}`, area: "car", title: s.days < 0 ? `${what} expired ${agoWord(s.days)}` : `${what} expires ${inWord(s.days)}`, detail: car.data.name, days: s.days, ids: [p.id, car.id], open: { to: "car" } });
    }
    const sv = serviceDue(mine, latestOdometer(car.data, mine), today);
    if (sv && sv.due) {
      const byKm = sv.km !== null && sv.km <= 500 && (sv.days === null || sv.days > 14);
      // a service due by distance: treat 100 km as about a day
      const days = byKm ? Math.floor(sv.km! / 100) : sv.days;
      const title = byKm ? (sv.km! <= 0 ? `Service ${groupNumber(-sv.km!)} km over` : `Service due in ${groupNumber(sv.km!)} km`) : sv.days! < 0 ? `Service ${lateWord(sv.days!)}` : `Service due ${inWord(sv.days!)}`;
      add({ key: `car:service:${sv.log.id}`, area: "car", title, detail: car.data.name, days, ids: [sv.log.id, car.id], open: { to: "car" }, boost: -10 });
    }
  }

  // warranties ending within a month
  for (const t of live(world.thing)) {
    if (t.data.gone) continue;
    const w = warrantyStatus(t.data, today);
    if (w.state !== "ending" || w.days === null) continue;
    add({ key: `thing:${t.id}:${t.data.warranty_until}`, area: "thing", title: `${t.data.name} warranty ${w.days === 0 ? "ends today" : `ends ${inWord(w.days)}`}`, days: w.days, tone: "warn", ids: [t.id], open: { to: "things" } });
  }

  // yearly dates within a week
  const names = new Map(live(world.person).map((p) => [p.id, p.data.name]));
  for (const d of live(world.date)) {
    const next = nextOccurrence(d.data.month, d.data.day, today);
    const days = daysBetween(today, next);
    if (days > 7) continue;
    const years = yearsAt(d.data.year, next);
    const who = d.data.person_id ? names.get(d.data.person_id) : "";
    const age = years && years > 0 ? (d.data.kind === "birthday" ? `turns ${years}` : d.data.kind === "anniversary" ? plural(years, "year") : "") : "";
    add({ key: `date:${d.id}:${next}`, area: "date", title: `${d.data.title} ${inWord(days)}`, detail: [who && !d.data.title.includes(who) ? who : "", age].filter(Boolean).join(" · ") || undefined, days, tone: "accent", ids: [d.id], open: { to: "dates" } });
  }

  // projects: past or near their due day; finished but not fully paid; a timer left running
  const workLogs = live(world.work_log);
  for (const p of live(world.project)) {
    if (p.data.status === "active" && p.data.due) {
      const days = daysBetween(today, p.data.due);
      if (days <= 7) add({ key: `project:${p.id}:${p.data.due}`, area: "project", title: days < 0 ? `${p.data.name} was due ${agoWord(days)}` : `${p.data.name} is due ${inWord(days)}`, days, ids: [p.id], open: { to: "project", id: p.id } });
    }
    if (p.data.status === "done") {
      const o = projectOwed(p.data, workLogs as any, p.id);
      if (o && o.owed > 0) add({ key: `work:${p.id}:owed`, area: "work", title: `${p.data.name}: ${money(o.owed, p.data.currency || currency)} still to be paid`, detail: `of ${money(o.worth, p.data.currency || currency)}`, days: null, tone: "warn", ids: [p.id], open: { to: "project", id: p.id }, boost: 15 });
    }
    if (typeof p.data.timer_from === "number" && p.data.timer_from > 0) {
      const min = Math.max(0, Math.round((now - p.data.timer_from) / 60000));
      const long = min >= 180;
      add({ key: `timer:${p.id}`, area: "timer", title: `Timer running on ${p.data.name}`, detail: min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`, days: 0, tone: long ? "warn" : "accent", ids: [p.id], open: { to: "project", id: p.id }, boost: long ? 10 : -20 });
    }
  }

  // money you lent, past its day
  for (const o of live(world.owed)) {
    if (o.data.type !== "loan" || o.data.closed || !o.data.due || o.data.due >= today) continue;
    const left = owedSummary(o as any, today).left;
    if (!(left > 0)) continue;
    const days = daysBetween(today, o.data.due);
    add({ key: `loan:${o.id}:${o.data.due}`, area: "loan", title: `${o.data.who || "Someone"} hasn't paid back ${money(left, o.data.currency || currency)}`, detail: lateWord(days), days, tone: "warn", ids: [o.id], open: { to: "owed", id: o.id } });
  }

  // a hisaab with nothing on it for two weeks: settle it
  const moneyRecs = live(world.money);
  const items = live(world.item);
  for (const f of live(world.fund)) {
    if (f.data.closed) continue;
    const s = fundSummary(f as any, moneyRecs as any, items as any);
    const dates = [f.data.date, ...(f.data.moves || []).map((m) => m.date), ...s.spends.map((m: any) => m.data.date)].filter((d): d is string => typeof d === "string");
    const last = dates.sort().pop() || today;
    const idle = daysBetween(last, today);
    if (idle < 14) continue;
    const what = `${f.data.from || "Someone"}'s money for ${String(f.data.purpose || "spending").toLowerCase()}`;
    const left = s.left > 0 ? `${money(s.left, f.data.currency || currency)} still with you` : s.left < 0 ? `they owe you ${money(-s.left, f.data.currency || currency)}` : "all spent";
    add({ key: `hisaab:${f.id}`, area: "hisaab", title: `Settle ${what}`, detail: `${left} · nothing on it for ${idle} days`, days: null, tone: "accent", ids: [f.id], open: { to: "fund", id: f.id } });
  }

  // practice you meant to keep up: a weekly goal and nothing for five days or more
  const practice = live(world.practice);
  for (const i of live(world.interest)) {
    if (i.data.archived || !(i.data.goal_min && i.data.goal_min > 0)) continue;
    const mine = practice.filter((p) => p.data.interest_id === i.id && p.data.date <= today);
    const last = mine.reduce<string | null>((m, p) => (!m || p.data.date > m ? p.data.date : m), null);
    const since = last ? daysBetween(last, today) : i.created_at ? daysBetween(isoDate(new Date(i.created_at)), today) : 0;
    if (since < 5) continue;
    add({ key: `practice:${i.id}`, area: "practice", title: last ? `${i.data.name}: no practice for ${since} days` : `${i.data.name}: not practised yet`, detail: `goal ${plural(i.data.goal_min, "min")} a week`, days: null, tone: "accent", ids: [i.id], open: { to: "interests" }, boost: Math.min(10, since - 5) });
  }
  const words = dueWords(live(world.word) as any, today).length;
  if (words >= 5) add({ key: "words", area: "words", title: `${words} words to go over`, days: null, tone: "accent", ids: [], open: { to: "review" } });

  // notes saved offline, waiting for the AI
  if (opts.online !== false) {
    const waiting = live(world.note).filter((n) => (n.data.tags || []).includes("inbox"));
    if (waiting.length)
      add({ key: "inbox", area: "inbox", title: waiting.length === 1 ? "A note saved offline is waiting for the AI" : `${waiting.length} notes saved offline are waiting for the AI`, days: 0, tone: "accent", ids: waiting.map((n) => n.id), open: { to: "notes" }, boost: -15 });
  }

  // spending well ahead of (or behind) last month at the same point
  const day = Number(today.slice(8, 10));
  const pace = moneyPace(moneyRecs as any, today, currency);
  if (day >= 5 && pace.change !== null && pace.now > 0 && Math.abs(pace.change) >= 0.15) {
    const pct = Math.round(Math.abs(pace.change) * 100);
    const up = pace.change > 0;
    add({ key: `spending:${today.slice(0, 7)}`, area: "spending", title: `Spending ${up ? "up" : "down"} ${pct}% on last month`, detail: `${money(pace.now, currency)} so far, ${money(pace.before, currency)} by now last month`, days: null, tone: up ? "warn" : "success", ids: [], open: { to: "money" }, boost: up ? 15 : -5 });
  }

  // what something else is already showing (the nudge card) isn't said twice
  const skip = new Set(opts.skip || []);
  const shown = skip.size ? out.filter((it) => !it.ids.length || it.ids.some((id) => !skip.has(id))) : out;

  // a busy day: four or more timed things still to come, or three things late or due today
  const timed = countTimed(world, today, now, opts.time && /^\d{2}:\d{2}$/.test(opts.time) ? opts.time : isoTime(new Date(now)));
  const pressing = shown.filter((it) => !it.learning && it.days !== null && it.days <= 0 && it.area !== "timer" && it.area !== "inbox").length;
  const busy = timed >= 4 || pressing >= 3;
  const kept = busy ? shown.filter((it) => !it.learning) : shown;
  kept.sort((a, b) => b.score - a.score || (a.days ?? 99) - (b.days ?? 99) || a.key.localeCompare(b.key));
  return { items: kept, busy, held: shown.length - kept.length };
}

// timed things still ahead today: events, reminders, to-dos with a time
function countTimed(world: AttentionWorld, today: string, now: number, time: string): number {
  // what's left of the day, by the owner's clock
  const [h, m] = time.split(":").map(Number);
  const end = now + Math.max(0, 1440 - (h * 60 + m)) * 60000;
  let n = 0;
  for (const e of live(world.event)) if (e.data.date === today && e.data.time && e.data.time >= time) n++;
  for (const r of live(world.reminder)) if (!r.data.done && r.data.at >= now && r.data.at < end) n++;
  for (const t of live(world.todo)) if (!t.data.done && t.data.due === today && t.data.time && t.data.time >= time) n++;
  return n;
}

// The list as lines for the assistant: what it is, its detail, and the record ids it's about.
export function attentionLines(items: AttentionItem[], max = 12): string[] {
  return items.slice(0, max).map((it) => `- ${it.title}${it.detail ? ` (${it.detail})` : ""}${it.ids.length ? ` [ids ${it.ids.slice(0, 4).join(", ")}]` : ""}`);
}
