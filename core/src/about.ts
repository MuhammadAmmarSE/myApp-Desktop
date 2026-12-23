// Everything the app holds about one person, or one project, gathered from the parts that keep it:
// a person's days, plans, money between you (theirs with you and yours with them stay apart),
// to-dos and what's remembered; a project's client, time, what's owed, the domains and servers it
// runs on, its to-dos and what's remembered. The person's and project's pages on both apps draw
// this, and the assistant reads it when one of them comes up. Nothing here is stored: records keep
// their own links, and to-dos and memories, which have none, are found by name.
import { addDays, daysBetween, nextOccurrence, yearsAt } from "./dates";
import { sortTodos } from "./derive";
import { dayWord, money as moneyWord, plural, shortDate, time12 } from "./format";
import { fundStanding, fundSummary, type FundSummary } from "./funds";
import type { DateData, PersonData, Rec, Relation } from "./kinds";
import { memoryExpired } from "./memory";
import { nudgeText } from "./nudges";
import { placeWords, projectPlace, type ProjectPlace, type SavedSession } from "./places";
import { owedLine, owedSummary, type OwedSummary } from "./owed";
import { daysWord, minutesInWords, projectOwed, projectStats, weekStart } from "./work";

const live = <T extends { deleted?: unknown }>(list: T[] | undefined): T[] => (list || []).filter((r) => !r.deleted);
const says = (text: string, name: string) => !!name && ` ${nudgeText(text)} `.includes(` ${name} `);

// ---------- a person ----------

export interface PersonWorld {
  person: Rec<"person">[];
  date?: Rec<"date">[];
  event?: Rec<"event">[];
  fund?: Rec<"fund">[];
  owed?: Rec<"owed">[];
  money?: Rec<"money">[];
  item?: Rec<"item">[];
  todo?: Rec<"todo">[];
  memory?: Rec<"memory">[];
}

export interface PersonView {
  person: Rec<"person">;
  dates: { rec: Rec<"date">; next: string; days: number; years: number | null }[]; // soonest first
  ahead: Rec<"event">[]; // plans with them, soonest first
  past: Rec<"event">[]; // newest first
  funds: { rec: Rec<"fund">; summary: FundSummary<Rec<"money">, Rec<"item">> }[]; // money they gave you to spend: open first
  owed: { rec: Rec<"owed">; summary: OwedSummary }[]; // your money that's with them: open first
  todos: Rec<"todo">[]; // open to-dos that name them
  memories: Rec<"memory">[]; // linked to them, or naming them; ended ones left out
}

// The words a person is called by in a to-do or a memory: their whole name, and their first name
// when nobody else has it. Not for yourself: everything is about you.
function namesOf(p: Rec<"person">, people: Rec<"person">[]): string[] {
  if (p.data.relation === "me") return [];
  const full = nudgeText(p.data.name);
  if (full.length < 2) return [];
  const first = full.split(" ")[0];
  const shared = people.some((x) => x.id !== p.id && nudgeText(x.data.name).split(" ").includes(first));
  return first !== full && first.length >= 3 && !shared ? [full, first] : [full];
}

export function personView(id: string, world: PersonWorld, today: string): PersonView | null {
  const people = live(world.person);
  const person = people.find((p) => p.id === id);
  if (!person) return null;
  const me = person.data.relation === "me";
  const full = nudgeText(person.data.name);
  const alone = people.filter((p) => nudgeText(p.data.name) === full).length === 1;
  // a hisaab or a loan written with only a name is theirs when nobody else has that name
  const theirs = (link: string | null | undefined, name: string) => (link ? link === id : !me && alone && !!full && nudgeText(name) === full);
  const names = namesOf(person, people);
  const named = (text: string) => names.some((n) => says(text, n));
  const money = live(world.money);
  const items = live(world.item);
  const events = live(world.event).filter((e) => e.data.person_id === id && e.data.date);
  const when = (a: Rec<"event">, b: Rec<"event">) => a.data.date.localeCompare(b.data.date) || (a.data.time || "").localeCompare(b.data.time || "");
  const openFirst = <T extends { rec: { data: { closed?: boolean; date: string } } }>(a: T, b: T) => Number(!!a.rec.data.closed) - Number(!!b.rec.data.closed) || b.rec.data.date.localeCompare(a.rec.data.date);
  return {
    person,
    dates: live(world.date)
      .filter((d) => d.data.person_id === id)
      .map((rec) => {
        const next = nextOccurrence(rec.data.month, rec.data.day, today);
        return { rec, next, days: daysBetween(today, next), years: yearsAt(rec.data.year, next) };
      })
      .sort((a, b) => a.days - b.days),
    ahead: events.filter((e) => e.data.date >= today).sort(when),
    past: events
      .filter((e) => e.data.date < today)
      .sort(when)
      .reverse(),
    funds: live(world.fund)
      .filter((f) => theirs(f.data.person_id, f.data.from))
      .map((rec) => ({ rec, summary: fundSummary(rec, money, items) }))
      .sort(openFirst),
    owed: live(world.owed)
      .filter((o) => theirs(o.data.person_id, o.data.who))
      .map((rec) => ({ rec, summary: owedSummary(rec, today) }))
      .sort(openFirst),
    todos: live(world.todo)
      .filter((t) => !t.data.done && named(`${t.data.title} ${t.data.notes || ""}`))
      .sort(sortTodos),
    memories: live(world.memory)
      .filter((m) => !memoryExpired(m.data, today) && ((m.data.related_ids || []).includes(id) || named(`${m.data.text} ${m.data.topic || ""}`)))
      .sort((a, b) => Number(!!b.data.pinned) - Number(!!a.data.pinned) || b.updated_at - a.updated_at),
  };
}

const dateName = (d: DateData) => (d.kind === "birthday" ? "Birthday" : d.kind === "anniversary" ? "Anniversary" : d.title);
export const dateYears = (d: DateData, years: number | null) => (years && years > 0 ? (d.kind === "birthday" ? `turns ${years}` : plural(years, "year")) : "");

// What matters about them now, in a few words each: a date within a month, the next plan, and money
// still open between you.
export function personHeads(v: PersonView, currency: string, today: string): string[] {
  const out: string[] = [];
  const d = v.dates[0];
  if (d && d.days <= 30) out.push(`${dateName(d.rec.data)} ${daysWord(d.days)}`);
  const e = v.ahead[0];
  const inDays = e ? daysBetween(today, e.data.date) : 99;
  if (inDays <= 30) out.push(`${e.data.title} ${inDays === 0 ? "today" : inDays === 1 ? "tomorrow" : `on ${dayWord(e.data.date, today)}`}`);
  for (const f of v.funds) if (!f.rec.data.closed && f.summary.left !== 0) out.push(f.summary.left > 0 ? `${moneyWord(f.summary.left, f.rec.data.currency || currency)} of theirs with you` : `They owe you ${moneyWord(-f.summary.left, f.rec.data.currency || currency)}`);
  for (const o of v.owed) if (!o.rec.data.closed && o.summary.left > 0) out.push(`${moneyWord(o.summary.left, o.rec.data.currency || currency)} of yours ${o.rec.data.type === "loan" ? "lent to them" : "with them"}`);
  return out;
}

// the same for the assistant, with the ids it needs to open or change something
export function personLines(v: PersonView, currency: string, today: string): string[] {
  const p = v.person.data;
  const out: string[] = [];
  if (p.notes) out.push(`Notes: ${p.notes.replace(/\s+/g, " ").slice(0, 300)}`);
  for (const d of v.dates.slice(0, 5)) out.push(`${d.rec.data.title}: ${dayWord(d.next, today)}${dateYears(d.rec.data, d.years) ? `, ${dateYears(d.rec.data, d.years)}` : ""} (id ${d.rec.id})`);
  for (const e of v.ahead.slice(0, 5)) out.push(`Plan: ${e.data.title}, ${dayWord(e.data.date, today)}${e.data.time ? ` ${time12(e.data.time)}` : ""}${e.data.place ? ` at ${e.data.place}` : ""} (id ${e.id})`);
  if (v.past[0]) out.push(`Last plan with them: ${v.past[0].data.title}, ${dayWord(v.past[0].data.date, today)}`);
  for (const f of v.funds.filter((x) => !x.rec.data.closed).slice(0, 5)) out.push(`Their money for ${String(f.rec.data.purpose || "spending").toLowerCase()}: ${fundStanding(f.rec, f.summary, currency)} (id ${f.rec.id})`);
  for (const o of v.owed.filter((x) => !x.rec.data.closed).slice(0, 5)) out.push(`${owedLine(o.rec, currency, today)} (id ${o.rec.id})`);
  for (const t of v.todos.slice(0, 5)) out.push(`To-do: ${t.data.title}${t.data.due ? `, due ${dayWord(t.data.due, today)}` : ""} (id ${t.id})`);
  return out;
}

// "my wife", "meri biwi", "mere bete": whoever has that relation, when it's one person
const MINE = "(?:my|mera|meri|mere|apni|apne|apna)";
const SAID: [Relation, string][] = [
  ["wife", "wife|biwi|begum"],
  ["husband", "husband|shohar"],
  ["son", "son|beta|bete"],
  ["daughter", "daughter|beti"],
];

// The people a message is about, for the assistant: by their whole name first, by their first name,
// or as "my wife". Never yourself, and never someone whose name is only part of another word.
export function peopleIn(text: string, people: Rec<"person">[], max = 2): Rec<"person">[] {
  const t = ` ${nudgeText(text)} `;
  if (!t.trim()) return [];
  const others = live(people).filter((p) => p.data.relation !== "me" && nudgeText(p.data.name).length >= 2);
  const full = others.filter((p) => says(t, nudgeText(p.data.name)));
  const firsts = new Set(full.map((p) => nudgeText(p.data.name).split(" ")[0]));
  const first = others.filter((p) => {
    const f = nudgeText(p.data.name).split(" ")[0];
    return !full.includes(p) && f.length >= 3 && !firsts.has(f) && says(t, f);
  });
  const kin = SAID.filter(([, words]) => new RegExp(` ${MINE} (?:${words}) `).test(t))
    .map(([rel]) => others.filter((p) => p.data.relation === rel))
    .filter((l) => l.length === 1)
    .map((l) => l[0]);
  return [...new Set([...full, ...kin, ...first])].slice(0, max);
}

// ---------- dates to start with ----------

const CLOSE: Relation[] = ["wife", "husband", "son", "daughter", "parent", "sibling", "family", "friend"];

// The dates most worth adding that aren't there yet: your own birthday, and the birthdays of the
// people you've added, closest first. Made from who's in the app, never from a guess at who's in
// your life.
export function dateStarters(people: Rec<"person">[], dates: Rec<"date">[], max = 5): { label: string; init: Partial<DateData> }[] {
  const who = live(people);
  const have = live(dates);
  const birthdays = new Set(have.filter((d) => d.data.kind === "birthday" && d.data.person_id).map((d) => d.data.person_id));
  const out: { label: string; init: Partial<DateData> }[] = [];
  const me = who.find((p) => p.data.relation === "me");
  if (!(me && birthdays.has(me.id)) && !have.some((d) => d.data.kind === "birthday" && nudgeText(d.data.title) === "my birthday")) out.push({ label: "My birthday", init: { kind: "birthday", title: "My birthday", person_id: me ? me.id : null } });
  const close = who
    .filter((p) => CLOSE.includes(p.data.relation) && p.data.name.trim() && !birthdays.has(p.id))
    .sort((a, b) => CLOSE.indexOf(a.data.relation) - CLOSE.indexOf(b.data.relation) || a.data.name.localeCompare(b.data.name));
  const anniversary = !have.some((d) => d.data.kind === "anniversary");
  for (const p of close.slice(0, max - out.length - (anniversary ? 1 : 0))) out.push({ label: birthdayOf(p.data), init: { kind: "birthday", title: birthdayOf(p.data), person_id: p.id } });
  if (anniversary) out.push({ label: "An anniversary", init: { kind: "anniversary" } });
  return out;
}
export const birthdayOf = (p: Pick<PersonData, "name">) => `${p.name.trim()}'s birthday`;

// what a date is called until you type your own; one that's neither has no name to guess at
export function dateTitle(kind: DateData["kind"], p?: Pick<PersonData, "name" | "relation"> | null): string {
  if (kind !== "birthday" && kind !== "anniversary") return "";
  if (!p) return kind === "birthday" ? "Birthday" : "Anniversary";
  return p.relation === "me" ? `My ${kind}` : kind === "birthday" ? birthdayOf(p) : `${p.name.trim()}'s anniversary`;
}

// ---------- a project ----------

export interface ProjectWorld {
  project: Rec<"project">[];
  client?: Rec<"client">[];
  work_log?: Rec<"work_log">[];
  domain?: Rec<"domain">[];
  server?: Rec<"server">[];
  todo?: Rec<"todo">[];
  memory?: Rec<"memory">[];
  sessions?: SavedSession[]; // the owner's saved Claude sessions, where they're known
}

export interface ProjectView {
  project: Rec<"project">;
  client: Rec<"client"> | null;
  logs: Rec<"work_log">[]; // newest first
  stats: ReturnType<typeof projectStats>;
  owed: ReturnType<typeof projectOwed>;
  weeks: WeekHours[];
  domains: Rec<"domain">[];
  servers: Rec<"server">[]; // the one it says, and the ones its domains point at
  place: ProjectPlace; // its code, where it's live, its domains, server and Claude session
  todos: Rec<"todo">[]; // open to-dos naming it, or tagged with it
  memories: Rec<"memory">[];
}

export interface WeekHours {
  week: string; // its Monday
  billable: number; // minutes
  other: number;
}

// minutes worked each week (Monday on) for the last `weeks` weeks, oldest first, billable and not
export function weeklyMinutes(logs: { data: { type: string; date: string; minutes?: number | null; billable?: boolean } }[], today: string, weeks = 8): WeekHours[] {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const out = Array.from({ length: weeks }, (_, i) => ({ week: addDays(first, 7 * i), billable: 0, other: 0 }));
  for (const l of logs) {
    if (l.data.type !== "time" || !l.data.minutes || l.data.date < first || l.data.date > today) continue;
    const w = out[Math.floor(daysBetween(first, l.data.date) / 7)];
    if (!w) continue;
    if (l.data.billable === false) w.other += l.data.minutes;
    else w.billable += l.data.minutes;
  }
  return out;
}

export function projectView(id: string, world: ProjectWorld, today: string): ProjectView | null {
  const project = live(world.project).find((p) => p.id === id);
  if (!project) return null;
  const logs = live(world.work_log)
    .filter((l) => l.data.project_id === id)
    .sort((a, b) => b.data.date.localeCompare(a.data.date) || b.created_at - a.created_at);
  const place = projectPlace(project, world);
  const name = nudgeText(project.data.name);
  const tag = name.replace(/ /g, "");
  const named = (text: string) => name.length >= 3 && says(text, name);
  return {
    project,
    client: (project.data.client_id && live(world.client).find((c) => c.id === project.data.client_id)) || null,
    logs,
    stats: projectStats(logs, id, today),
    owed: projectOwed(project.data, logs, id),
    weeks: weeklyMinutes(logs, today),
    domains: place.domains,
    servers: place.servers,
    place,
    todos: live(world.todo)
      .filter((t) => !t.data.done && (named(`${t.data.title} ${t.data.notes || ""}`) || (tag.length >= 3 && (t.data.tags || []).some((x) => nudgeText(x).replace(/ /g, "") === tag))))
      .sort(sortTodos),
    memories: live(world.memory)
      .filter((m) => !memoryExpired(m.data, today) && ((m.data.related_ids || []).includes(id) || named(`${m.data.text} ${m.data.topic || ""}`)))
      .sort((a, b) => Number(!!b.data.pinned) - Number(!!a.data.pinned) || b.updated_at - a.updated_at),
  };
}

// one project in a line, for the assistant: who it's for, when it's due, the time and the money
export function projectLine(v: ProjectView, currency: string, today: string): string {
  const p = v.project.data;
  const cur = p.currency || currency;
  const bits = [
    v.client ? `for ${v.client.data.name}` : "their own",
    p.status,
    p.due && p.status !== "done" ? `due ${shortDate(p.due, today)} (${daysWord(daysBetween(today, p.due))})` : "",
    v.stats.minutes ? `${minutesInWords(v.stats.thisWeek)} this week, ${minutesInWords(v.stats.minutes)} in all` : "no time logged",
    v.owed ? (v.owed.owed > 0 ? `${moneyWord(v.owed.owed, cur)} still to be paid of ${moneyWord(v.owed.worth, cur)}${p.rate_unit === "fixed" ? "" : ` (${minutesInWords(v.stats.billable)} billable at ${moneyWord(p.rate || 0, cur)} an hour)`}` : v.owed.worth > 0 ? "paid in full" : "") : v.stats.paid ? `${moneyWord(v.stats.paid, cur)} paid` : "",
    placeWords(v.place),
  ];
  return `${p.name}: ${bits.filter(Boolean).join("; ")} (id ${v.project.id})`;
}

// What a client's projects come to: how many are going, the time this week, and what's still to be
// paid, a figure for each currency (rupees are never added to dollars).
export function clientSummary(id: string, world: { project?: Rec<"project">[]; work_log?: Rec<"work_log">[] }, today: string, currency: string): { projects: number; going: number; thisWeek: number; owed: { amount: number; currency: string }[] } {
  const projects = live(world.project).filter((p) => p.data.client_id === id);
  const logs = live(world.work_log);
  const owed = new Map<string, number>();
  let thisWeek = 0;
  for (const p of projects) {
    thisWeek += projectStats(logs, p.id, today).thisWeek;
    if (p.data.status === "idea") continue;
    const o = projectOwed(p.data, logs, p.id);
    if (o && o.owed > 0) owed.set(p.data.currency || currency, (owed.get(p.data.currency || currency) || 0) + o.owed);
  }
  return {
    projects: projects.length,
    going: projects.filter((p) => p.data.status !== "done").length,
    thisWeek,
    owed: [...owed.entries()].map(([cur, n]) => ({ amount: Math.round(n * 100) / 100, currency: cur })).sort((a, b) => b.amount - a.amount),
  };
}
