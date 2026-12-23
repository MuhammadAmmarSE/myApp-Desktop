// "Brief me": the day in a few lines, to read or hear. It is made only from records, by rule: what's
// on today, what's late or waiting, renewals, money, what's coming, work and practice, in that
// order. A part with nothing in it is left out (today says when it's empty), so it never pads and
// never invents urgency. You choose the parts (`brief_skip` in About you, so every device and the
// assistant leave out the same ones). Pure: the phone, the computer and the server get the same
// lines, offline too; nothing here writes a record or makes a nudge.
import { attention, type AttentionArea, type AttentionItem, type AttentionOpen, type AttentionWorld } from "./attention";
import { addDays, daysBetween, isoDate, isoTime, nextOccurrence, parseDate, yearsAt } from "./dates";
import { dayWord, MONTHS_LONG, plural, time12, WEEKDAYS_LONG } from "./format";
import { BRIEF_PARTS, type BriefPart, type NudgeData, type ProfileData } from "./kinds";
import { hideSecrets, isActiveNudge, nudgeWhen } from "./nudges";
import { clockWords } from "./profile";

export const BRIEF_PART_WORD: Record<BriefPart, { name: string; hint: string }> = {
  today: { name: "Today", hint: "Plans, reminders, to-dos and what to buy today" },
  late: { name: "Late and waiting", hint: "To-dos past their day, notes waiting for the AI, reminders from the assistant" },
  renewals: { name: "Renewals", hint: "Domains, servers, the car's papers and service, warranties" },
  money: { name: "Money", hint: "Bills this week, loans past their day, hisaabs to settle, how spending is going" },
  coming: { name: "Coming up", hint: "Plans this week, birthdays and dates in the next two, tomorrow's to-dos" },
  work: { name: "Work", hint: "Projects near their day, money still to be paid, a timer running" },
  learning: { name: "Practice and words", hint: "Practice you meant to keep up and words to go over (left out on a full day)" },
};

// the parts you hear: all of them, less the ones you left out
export const briefParts = (p: ProfileData | null | undefined): BriefPart[] => {
  const skip: readonly unknown[] = Array.isArray(p?.brief_skip) ? p!.brief_skip! : [];
  return BRIEF_PARTS.filter((x) => !skip.includes(x));
};
// what to save in About you when a part is switched on or off (the last one stays on: a briefing
// with nothing in it isn't one)
export function briefSkip(p: ProfileData | null | undefined, part: BriefPart, on: boolean): BriefPart[] {
  const now = briefParts(p);
  const next = on ? BRIEF_PARTS.filter((x) => x === part || now.includes(x)) : now.filter((x) => x !== part);
  const keep = next.length ? next : now;
  return BRIEF_PARTS.filter((x) => !keep.includes(x));
}

export type BriefArea = AttentionArea | "event" | "reminder" | "buy" | "nudge";
export interface BriefLine {
  key: string;
  area: BriefArea;
  title: string;
  detail?: string;
  tone: AttentionItem["tone"] | "text"; // danger and warn only when the record says so
  ids: string[];
  open: AttentionOpen;
}
export interface BriefSection {
  part: BriefPart;
  title: string;
  lines: BriefLine[];
}
export interface Brief {
  sections: BriefSection[]; // only the ones with something in them
  calm: string; // what to say about today when nothing is on it ("" when something is, or it's left out)
  nothing: boolean; // no part has anything
  held: number; // practice and words left for a lighter day
  spoken: string; // the whole of it to say, short enough for a phone's own voice
}

export interface BriefOptions {
  today: string; // YYYY-MM-DD, local
  now: number; // epoch ms
  currency: string;
  parts?: readonly BriefPart[]; // all of them by default
  name?: string; // what to call them
  online?: boolean; // whether the AI can be reached (notes waiting for it)
  // the owner's clock, when it isn't this machine's (the server)
  local?: (ms: number) => { date: string; time: string };
}
export interface BriefWorld extends AttentionWorld {
  nudge?: { id: string; data: NudgeData; deleted?: unknown }[];
}

// The phone's own voice stops at 700 characters; an answer longer than that isn't short anyway.
export const BRIEF_SPOKEN_MAX = 640;

const AREA_PART: Record<AttentionArea, BriefPart> = {
  todo: "late",
  inbox: "late",
  renewal: "renewals",
  car: "renewals",
  thing: "renewals",
  bill: "money",
  loan: "money",
  hisaab: "money",
  spending: "money",
  date: "coming",
  project: "work",
  work: "work",
  timer: "work",
  practice: "learning",
  words: "learning",
};
const LEAD: Record<BriefPart, string> = { today: "Today", late: "Waiting on you", renewals: "To renew", money: "Money", coming: "Coming up", work: "Work", learning: "To practise" };

type Live<T> = T & { deleted?: unknown };
const live = <T,>(list: Live<T>[] | undefined): T[] => (list || []).filter((r) => !r.deleted);
// (plain order: localeCompare puts signs before digits)
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const andList = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
const cut = (s: string, n = 80) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);
const tidy = (s: unknown) => hideSecrets(String(s || "").replace(/\s+/g, " ").trim());
// "today", "tomorrow", "on Friday", "on Wednesday 6 January"
const onDay = (date: string, today: string) => {
  const n = daysBetween(today, date);
  if (n < 2) return n ? "tomorrow" : "today";
  const d = parseDate(date);
  return `on ${WEEKDAYS_LONG[d.getDay()]}${n < 7 ? "" : ` ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`}`;
};

// as it's said: amounts in words' order, no dots or signs read out
export const speakable = (s: string) =>
  s
    .replace(/−\s?/g, "minus ")
    .replace(/\bRs\s?([\d,.]*\d)/g, "$1 rupees")
    .replace(/\s*·\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();

// what one phrase says of a line; the quiet second part only where it adds something to hear
function sayItem(it: AttentionItem): string {
  const d = it.area === "hisaab" ? (it.detail || "").split(" · ")[0] : it.area === "spending" || it.area === "practice" || it.area === "timer" ? "" : it.detail || "";
  if (it.area === "todo" && it.ids.length > 1) return `${it.title}${d ? `: ${d}` : ""}`;
  if (it.area === "car" && d) return `${d}: ${it.title}`;
  return `${it.title}${d ? `, ${d}` : ""}`;
}

export function brief(world: BriefWorld, opts: BriefOptions): Brief {
  const { today, now, currency } = opts;
  const local = opts.local || ((ms: number) => ({ date: isoDate(new Date(ms)), time: isoTime(new Date(ms)) }));
  const on = new Set<BriefPart>(opts.parts || BRIEF_PARTS);
  const time = local(now).time;
  // a plan that began within the last ten minutes is still one to go to
  const since = local(now - 600000);
  const from = since.date === today ? since.time : "00:00";
  const attn = attention(world, { today, now, time, currency, online: opts.online });
  const lines = new Map<BriefPart, BriefLine[]>();
  // what's said of a part, given how many things there's room for
  const says = new Map<BriefPart, ((n: number) => string[])[]>();
  const add = (part: BriefPart, line: BriefLine, say?: string) => {
    if (!on.has(part)) return;
    lines.set(part, (lines.get(part) || []).concat({ ...line, title: tidy(line.title), detail: line.detail ? tidy(line.detail) : undefined }));
    if (say) phrase(part, () => [say]);
  };
  const phrase = (part: BriefPart, f: (n: number) => string[]) => says.set(part, (says.get(part) || []).concat(f));

  // ---------- today ----------
  // yearly dates: today's belong to today (or to what's coming, when today is left out)
  const names = new Map(live(world.person).map((p) => [p.id, p.data.name]));
  const dates = live(world.date)
    .map((d) => ({ d, next: nextOccurrence(d.data.month, d.data.day, today) }))
    .map((x) => ({ ...x, days: daysBetween(today, x.next) }))
    .filter((x) => x.days <= 14)
    .sort((a, b) => a.days - b.days);
  const dateLine = ({ d, next, days }: (typeof dates)[number]) => {
    const years = yearsAt(d.data.year, next);
    const who = d.data.person_id ? names.get(d.data.person_id) || "" : "";
    const age = years && years > 0 ? (d.data.kind === "birthday" ? `turns ${years}` : d.data.kind === "anniversary" ? plural(years, "year") : "") : "";
    const detail = [who && !d.data.title.includes(who) ? who : "", age].filter(Boolean).join(" · ");
    const line: BriefLine = { key: `date:${d.id}:${next}`, area: "date", title: d.data.title, detail: [days ? dayWord(next, today) : "Today", detail].filter(Boolean).join(" · "), tone: "accent", ids: [d.id], open: d.data.person_id && names.has(d.data.person_id) ? { to: "person", id: d.data.person_id } : { to: "dates" } };
    return { line, say: `${d.data.title} ${onDay(next, today)}${detail ? `, ${detail}` : ""}` };
  };
  for (const x of dates.filter((x) => x.days === 0)) {
    const { line, say } = dateLine(x);
    add(on.has("today") ? "today" : "coming", line, say);
  }
  type Timed = { at: string; line: BriefLine; say: string };
  const timed: Timed[] = [];
  const planLine = (e: { id: string; data: { title: string; date: string; time?: string | null; place?: string } }, day = ""): Timed => ({
    at: e.data.time || "",
    line: { key: `event:${e.id}`, area: "event", title: e.data.title, detail: [day, e.data.time ? time12(e.data.time) : "All day", e.data.place || ""].filter(Boolean).join(" · "), tone: "text", ids: [e.id], open: { to: "plans", id: e.id } },
    say: `${e.data.title}${day ? ` ${onDay(e.data.date, today)}` : ""}${e.data.time ? ` at ${clockWords(e.data.time)}` : ""}`,
  });
  const events = live(world.event);
  for (const e of events) if (e.data.date === today && (!e.data.time || e.data.time >= from)) timed.push(planLine(e));
  const past = (t: string) => t < time;
  for (const r of live(world.reminder)) {
    if (r.data.done || typeof r.data.at !== "number") continue;
    const l = local(r.data.at);
    if (l.date !== today) continue;
    const was = past(l.time) ? "was at " : "";
    timed.push({ at: l.time, line: { key: `reminder:${r.id}`, area: "reminder", title: r.data.text, detail: `${was ? "Was at " : ""}${time12(l.time)}`, tone: was ? "warn" : "text", ids: [r.id], open: { to: "todos" } }, say: was ? `${r.data.text}, which was for ${clockWords(l.time)}` : `${r.data.text} at ${clockWords(l.time)}` });
  }
  const open = live(world.todo).filter((t) => !t.data.done);
  const due = open.filter((t) => t.data.due === today || (!t.data.due && t.data.priority === "high"));
  for (const t of due) {
    if (!t.data.time || t.data.due !== today) continue;
    const was = past(t.data.time);
    timed.push({ at: t.data.time, line: { key: `todo:${t.id}`, area: "todo", title: t.data.title, detail: `${was ? "Was at " : ""}${time12(t.data.time)}`, tone: was ? "warn" : "text", ids: [t.id], open: { to: "todos" } }, say: was ? `${t.data.title}, which was for ${clockWords(t.data.time)}` : `${t.data.title} at ${clockWords(t.data.time)}` });
  }
  for (const x of timed.sort((a, b) => byText(a.at, b.at) || a.line.title.localeCompare(b.line.title))) add("today", x.line, x.say);
  // the rest of today's to-dos: a line each, said together
  const rest = due.filter((t) => !(t.data.time && t.data.due === today)).sort((a, b) => (a.data.priority === "high" ? 0 : 1) - (b.data.priority === "high" ? 0 : 1) || (a.data.rank ?? 1e12) - (b.data.rank ?? 1e12) || a.data.title.localeCompare(b.data.title));
  const together = (list: string[], word: (n: number) => string) => (n: number) => {
    const shown = list.slice(0, Math.max(1, n)).map((t) => cut(tidy(t), 60));
    const more = list.length - shown.length;
    return [list.length === 1 ? shown[0] : `${word(list.length)}: ${andList(more ? shown.concat(`${more} more`) : shown)}`];
  };
  for (const t of rest) add("today", { key: `todo:${t.id}`, area: "todo", title: t.data.title, detail: t.data.priority === "high" ? "Important" : undefined, tone: "text", ids: [t.id], open: { to: "todos" } });
  if (rest.length) phrase("today", together(rest.map((t) => t.data.title), (n) => `${n} to-dos`));
  const buy = live(world.item).filter((i) => !i.data.done && i.data.mode === "store" && i.data.today);
  if (buy.length) {
    const what = buy.map((i) => i.data.name);
    add("today", { key: "buy", area: "buy", title: buy.length === 1 ? `Buy ${what[0]}` : `${buy.length} things to buy`, detail: buy.length === 1 ? undefined : what.slice(0, 4).join(", ") + (what.length > 4 ? "…" : ""), tone: "text", ids: buy.map((i) => i.id), open: { to: "lists" } });
    phrase("today", buy.length === 1 ? () => [`buy ${tidy(what[0])}`] : together(what, (n) => `${n} things to buy`));
  }

  // ---------- what needs attention, by part (dates have their own lines) ----------
  for (const it of attn.items) {
    if (it.area === "date") continue;
    add(AREA_PART[it.area], { key: it.key, area: it.area, title: it.title, detail: it.detail, tone: it.tone, ids: it.ids, open: it.open }, sayItem(it));
  }
  // what the assistant said it would bring up, once its time has come, in its own words (the app's
  // nudges are about the same records as the lines above, so they aren't told again)
  for (const n of live(world.nudge)) {
    if (!isActiveNudge(n) || n.data.created_by !== "assistant" || nudgeWhen(n) > now) continue;
    add("late", { key: `nudge:${n.id}`, area: "nudge", title: n.data.text, detail: "From your assistant", tone: "accent", ids: [n.id], open: { to: "nudges" } }, n.data.text);
  }

  // ---------- coming up ----------
  const week = addDays(today, 7);
  const tomorrow = addDays(today, 1);
  const coming: { at: string; line: BriefLine; say: string }[] = [];
  for (const e of events)
    if (e.data.date > today && e.data.date <= week) {
      const p = planLine(e, dayWord(e.data.date, today));
      coming.push({ ...p, at: `${e.data.date} ${e.data.time || ""}` });
    }
  for (const r of live(world.reminder)) {
    if (r.data.done || typeof r.data.at !== "number") continue;
    const l = local(r.data.at);
    if (l.date !== tomorrow) continue;
    coming.push({ at: `${l.date} ${l.time}`, line: { key: `reminder:${r.id}`, area: "reminder", title: r.data.text, detail: `Tomorrow · ${time12(l.time)}`, tone: "text", ids: [r.id], open: { to: "todos" } }, say: `${r.data.text} tomorrow at ${clockWords(l.time)}` });
  }
  for (const x of dates) if (x.days > 0) coming.push({ at: x.next, ...dateLine(x) });
  const next = open.filter((t) => t.data.due === tomorrow);
  if (next.length) {
    const what = next.map((t) => t.data.title);
    coming.push({
      at: `${tomorrow} ~`,
      line: { key: "todo:tomorrow", area: "todo", title: next.length === 1 ? what[0] : `${next.length} to-dos for tomorrow`, detail: next.length === 1 ? "Tomorrow" : what.slice(0, 3).join(", ") + (what.length > 3 ? "…" : ""), tone: "text", ids: next.map((t) => t.id), open: { to: "todos" } },
      say: next.length === 1 ? `${what[0]} tomorrow` : `${next.length} to-dos tomorrow`,
    });
  }
  for (const x of coming.sort((a, b) => byText(a.at, b.at))) add("coming", x.line, x.say);

  const sections = BRIEF_PARTS.filter((p) => (lines.get(p) || []).length).map((part) => ({ part, title: BRIEF_PART_WORD[part].name, lines: lines.get(part)! }));
  const nothing = !sections.length;
  const calm = on.has("today") && !lines.get("today") ? "Nothing planned or due today." : "";
  return { sections, calm, nothing, held: on.has("learning") ? attn.held : 0, spoken: speak(sections, says, { today, name: tidy(opts.name).split(" ")[0], calm, all: on.size === BRIEF_PARTS.length }) };
}

function speak(sections: BriefSection[], says: Map<BriefPart, ((n: number) => string[])[]>, o: { today: string; name: string; calm: string; all: boolean }): string {
  if (!sections.length)
    return `Nothing pressing${o.name ? `, ${o.name}` : ""}. ${o.all ? "Nothing planned or due today, and nothing late or coming up." : o.calm || "Nothing in the parts you chose."}`;
  const day = WEEKDAYS_LONG[parseDate(o.today).getDay()];
  const intro = o.name ? `${o.name}, here's your ${day}.` : `Here's your ${day}.`;
  const part = (s: BriefSection, n: number) => {
    const all = says.get(s.part) || [];
    const shown = all.slice(0, n).flatMap((f) => f(n));
    const more = all.length - n;
    return `${LEAD[s.part]}: ${shown.map((x) => cut(tidy(x), 160)).concat(more > 0 ? `and ${more} more` : []).join("; ")}.`;
  };
  const whole = (list: BriefSection[], n: number, end = "") => speakable([intro, o.calm, ...list.map((s) => part(s, n)), end].filter(Boolean).join(" "));
  // fewer things from each part until it fits, then fewer parts (and it says so)
  for (const n of [5, 4, 3, 2, 1]) {
    const text = whole(sections, n);
    if (text.length <= BRIEF_SPOKEN_MAX) return text;
  }
  for (let k = sections.length - 1; k > 0; k--) {
    const text = whole(sections.slice(0, k), 1, "The rest is on the screen.");
    if (text.length <= BRIEF_SPOKEN_MAX) return text;
  }
  return whole(sections.slice(0, 1), 1, "The rest is on the screen.").slice(0, BRIEF_SPOKEN_MAX);
}

// The same briefing as lines for the assistant, with the ids it can look up.
export function briefLines(b: Brief, each = 6): string[] {
  const out: string[] = b.calm ? [`- Today: ${b.calm.toLowerCase().replace(/\.$/, "")}`] : [];
  for (const s of b.sections) {
    for (const l of s.lines.slice(0, each)) out.push(`- ${s.title}: ${l.title}${l.detail ? ` (${l.detail})` : ""}${l.ids.length ? ` [ids ${l.ids.slice(0, 4).join(", ")}]` : ""}`);
    if (s.lines.length > each) out.push(`- ${s.title}: and ${s.lines.length - each} more`);
  }
  return out;
}

// ---------- asked for in words ----------

// "Brief me", "what's my day", "aaj ka din batao", "آج کا دن بتاؤ": the whole of what was said, so
// "brief me on the clinic project" and "what's on today's list for Ali" still go to the AI.
const ASKS = [
  /^(give me |read me |tell me |i want |show me )?(my |a |the |todays )?(quick |short |daily |morning |evening )?(brief|briefing|rundown|run down)( for today| of (the|my) day)?$/,
  /^brief me( (on|about) (today|my day|the day))?$/,
  /^catch me up$/,
  /^whats (on )?(my day|today|on today|on for today|on my plate|on my plate today)( like| looking like)?$/,
  /^(how|what) does my day look( like)?$/,
  /^hows my day( looking)?$/,
  /^what (do i have|have i got) (on )?today$/,
  /^(mujhe )?(brief|briefing) (karo|kar do|kardo|do|de do|dedo|dein|batao|suna do|sunao)$/,
  /^(mera |aa?j ka )(din|plan|schedule)( (kaisa hai|kya hai|batao|bata do|sunao))?$/,
  /^aa?j (mera )?(kya hai|kya kya hai|kya karna hai|kya kya karna hai|kya plan hai)$/,
  /^(مجھے )?(بریف|بریفنگ) (کرو|کر دو|دو|دے دو|سناؤ)$/,
  /^(میرا|آج کا) (دن|پلان)( (کیسا ہے|کیا ہے|بتاؤ|بتا دو|سناؤ))?$/,
  /^آج (میرا )?(کیا ہے|کیا کیا ہے|کیا کرنا ہے|کیا کیا کرنا ہے|کیا پلان ہے)$/,
];
export function wantsBrief(text: unknown): boolean {
  const t = String(text || "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .replace(/^((hey|hi|ok|okay) )?((app|redline|assistant) )?((can|could|will|would) you )?(please |zara )?/, "")
    .replace(/( (please|now|zara|thanks))+$/, "");
  return t.length > 0 && t.length < 60 && ASKS.some((re) => re.test(t));
}
