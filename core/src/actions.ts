// Quick capture: the AI reads what you typed and proposes actions; you confirm each one; the app
// turns confirmed actions into records. The server cleans what the AI sent (cleanActions) and the
// apps clean it again before saving, so a bad answer can never write a bad record.

import { isValidDate, isValidTime, toEpoch } from "./dates";
import { EXPENSE_CATEGORIES, FundMove, INCOME_CATEGORIES, isKind, Kind, KindData, MEMORY_TYPES, MemoryType, OwedMove, PotData, PotMove, PotRule, PotSplit, PotType, Relation, RELATIONS, WorkLogData } from "./kinds";
import { hideSecrets, nudgeText } from "./nudges";
import { potMoveFor } from "./pots";
import { nameWithoutQty } from "./purchase";
import { cleanChange, describeRecord, KIND_SPECS, recordDoc, type Found } from "./assist";
import { normalize, scoreDoc } from "./search";

// from_fund on an item or an expense: bought with money someone gave you; "new" = the money given
// in the same capture, otherwise the id of a hisaab still open. pot on an expense: the pot it comes
// out of; split on an income: how much of it goes into which pot. A pot is "new" (made in the same
// capture) or the id of one of your pots; in a move, null is money not in a pot.
export type Action =
  | { type: "todo"; title: string; due?: string | null; time?: string | null; priority?: "high" | "normal"; notes?: string }
  | { type: "item"; name: string; qty?: string; list: "grocery" | "shopping"; mode: "store" | "online"; today: boolean; from_fund?: string }
  | { type: "event"; title: string; date: string; time?: string | null; place?: string; note?: string; remind_min?: number | null; person?: string }
  | { type: "reminder"; text: string; date: string; time: string }
  | { type: "money"; money_type: "expense" | "income"; amount: number; category: string; note?: string; date: string; from_fund?: string; pot?: string; split?: { pot: string; amount: number }[] }
  | { type: "note"; title: string; body: string; tags: string[] }
  | { type: "clip"; text: string; title?: string; tags: string[] }
  | { type: "date"; title: string; date_kind: "birthday" | "anniversary" | "other"; month: number; day: number; year?: number | null; person?: string | null }
  // money someone gave you to spend for them; adds_to = more money on a hisaab you already have
  | { type: "fund"; from: string; amount: number; purpose: string; date: string; note?: string; adds_to?: string }
  // a new pot for your own money, and money moved between pots
  | { type: "pot"; name: string; pot_type: PotType; target?: number | null; target_date?: string | null; rule?: PotRule | null; opening?: number | null }
  | { type: "pot_move"; from: string | null; to: string | null; amount: number; date: string; note?: string }
  // your own money with someone: kept for you or lent (owed), and a step on one you have
  // (owed_move: took some back / paid back, or gave / lent more); owed is its id
  | { type: "owed"; owed_type: "keeping" | "loan"; who: string; amount: number; date: string; due?: string | null; account?: "cash" | "bank" | "card" | "wallet"; note?: string }
  | { type: "owed_move"; owed: string; move: "back" | "more"; amount: number; date: string; note?: string }
  // someone new; something about you worth remembering (person: who it's about, when it's someone)
  | { type: "person"; name: string; relation: Relation; phone?: string; notes?: string; details?: { label: string; value: string }[] }
  | { type: "memory"; text: string; memory_type: MemoryType; topic?: string; until?: string | null; person?: string }
  // time spent on an interest: interest is its id, or null for a new one called `name`
  | { type: "practice"; interest: string | null; name: string; minutes: number; date: string; note?: string }
  // time worked on one of your projects, or a payment for it
  | { type: "work"; project: string; work_type: "time" | "payment"; minutes?: number; amount?: number; billable?: boolean; date: string; note?: string }
  // something you already have, changed (set: only the fields that change) or deleted; id is one of
  // the records the app sent with the text (ctx.get), title what it was called
  | { type: "change"; id: string; kind: Kind; set: Record<string, unknown>; title: string }
  | { type: "remove"; id: string; kind: Kind; title: string };

export type ActionType = Action["type"];
export const ACTION_TYPES: ActionType[] = ["todo", "item", "event", "reminder", "money", "note", "clip", "date", "fund", "pot", "pot_move", "owed", "owed_move", "person", "memory", "practice", "work", "change", "remove"];
// The ones added since the first apps: an app says it takes them (context.accepts), so a server
// newer than the app never proposes a card the app would drop without a word.
export const NEWER_ACTIONS = ["person", "memory", "practice", "work"] as const;

// Where each action lands, in words the screens use.
export const ACTION_AREA: Record<ActionType, string> = {
  todo: "To-do",
  item: "List",
  event: "Calendar",
  reminder: "Reminder",
  money: "Money",
  note: "Note",
  clip: "Saved",
  date: "Dates",
  fund: "Hisaab",
  pot: "Pots",
  pot_move: "Pots",
  owed: "With others",
  owed_move: "With others",
  person: "People",
  memory: "Remember",
  practice: "Practice",
  work: "Work",
  change: "Change",
  remove: "Delete",
};

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const longStr = (v: unknown, max = 20000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (list.find((x) => x.toLowerCase() === s) as T) || fallback;
};
const num = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string") return Number(v.replace(/[,\s]/g, "").replace(/^[^\d.-]+/, ""));
  return NaN;
};
export const cleanTags = (v: unknown) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\s]+/) : [])
    .map((t) => str(t, 32).toLowerCase().replace(/^#/, "").replace(/[^a-z0-9\-_ ]/g, "").trim())
    .filter(Boolean)
    .filter((t, i, a) => a.indexOf(t) === i)
    .slice(0, 8);
const category = (v: unknown, type: "expense" | "income") => {
  const list: readonly string[] = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const s = str(v, 40).toLowerCase();
  return list.find((c) => c.toLowerCase() === s) || list.find((c) => s && c.toLowerCase().startsWith(s)) || "Other";
};

// ctx.funds: the ids of the hisaabs still open, the only ones an action may point at; ctx.pots:
// the ids of your pots; ctx.owed: the ids of your money with others (kept or lent), still open
// ctx.get: one of the records the app sent with the text (what you just added or changed, and what
// matches your words), the only ones a change or a deletion may name
export interface CaptureCtx {
  today: string;
  funds?: string[];
  pots?: string[];
  owed?: string[];
  // your interests and projects: practice and work can only be on one of these (or a new interest)
  interests?: { id: string; name: string }[];
  projects?: { id: string; name: string }[];
  get?: (id: string) => Found | null;
}
const fundRef = (v: unknown, ctx: CaptureCtx) => {
  const s = str(v, 64);
  if (!s) return undefined;
  if (s.toLowerCase() === "new") return "new";
  return (ctx.funds || []).includes(s) ? s : undefined;
};

const potRef = (v: unknown, ctx: CaptureCtx) => {
  const s = str(v, 64);
  if (!s) return undefined;
  if (s.toLowerCase() === "new") return "new";
  return (ctx.pots || []).includes(s) ? s : undefined;
};
// a move's end: a pot, or null for money not in a pot ("free", nothing); undefined = no such pot
const moveEnd = (v: unknown, ctx: CaptureCtx): string | null | undefined => {
  const s = str(v, 64).toLowerCase();
  if (!s || s === "null" || s === "free" || s === "none") return null;
  return potRef(v, ctx);
};
const amountOf = (v: unknown) => {
  const n = Math.round(num(v) * 100) / 100;
  return Number.isFinite(n) && n > 0 && n <= 1e12 ? n : NaN;
};
export const POT_RULE_KINDS = ["percent", "fixed", "fill"] as const;
export function cleanRule(v: unknown): PotRule | null {
  if (!v || typeof v !== "object") return null;
  const kind = oneOf((v as any).kind, POT_RULE_KINDS, "percent");
  if (kind === "fill") return { kind };
  const value = Math.round(num((v as any).value) * 100) / 100;
  if (!(value > 0) || (kind === "percent" && value > 100) || value > 1e12) return null;
  return { kind, value };
}

// One raw action from the AI -> a clean Action, or null when it can't be used.
export function cleanAction(raw: any, ctx: CaptureCtx): Action | null {
  if (!raw || typeof raw !== "object") return null;
  const type = str(raw.type, 20).toLowerCase();
  const date = (v: unknown) => (isValidDate(v) ? (v as string) : null);
  const time = (v: unknown) => (isValidTime(v) ? (v as string) : null);
  switch (type) {
    case "todo": {
      const title = str(raw.title, 200);
      if (!title) return null;
      return { type, title, due: date(raw.due), time: time(raw.time), priority: raw.priority === "high" ? "high" : "normal", notes: str(raw.notes, 1000) || undefined };
    }
    case "item": {
      const name = str(raw.name, 120);
      if (!name) return null;
      const mode = oneOf(raw.mode, ["store", "online"] as const, "store");
      const qty = str(raw.qty, 40) || undefined;
      // "Mint (a little)" with "a little" as the quantity too: the name says it once, without it
      const item: Action = { type, name: nameWithoutQty(name, qty), qty, list: oneOf(raw.list, ["grocery", "shopping"] as const, "grocery"), mode, today: mode === "store" ? raw.today !== false : false };
      const from_fund = fundRef(raw.from_fund, ctx);
      return from_fund ? Object.assign(item, { from_fund }) : item;
    }
    case "event": {
      const title = str(raw.title, 200);
      const d = date(raw.date);
      if (!title || !d) return null;
      const rm = num(raw.remind_min);
      return { type, title, date: d, time: time(raw.time), place: str(raw.place, 200) || undefined, note: str(raw.note, 1000) || undefined, remind_min: Number.isFinite(rm) && rm >= 0 && rm <= 10080 ? Math.round(rm) : null, ...(str(raw.person, 80) ? { person: str(raw.person, 80) } : {}) };
    }
    case "reminder": {
      const text = str(raw.text, 300);
      const d = date(raw.date) || ctx.today;
      const t = time(raw.time);
      if (!text || !t) return null;
      return { type, text, date: d, time: t };
    }
    case "money": {
      const money_type = oneOf(raw.money_type ?? raw.kind, ["expense", "income"] as const, "expense");
      const amount = Math.round(num(raw.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return null;
      const m: Extract<Action, { type: "money" }> = { type, money_type, amount, category: category(raw.category, money_type), note: str(raw.note, 300) || undefined, date: date(raw.date) || ctx.today };
      // only spending comes out of money someone gave you, and that money isn't yours to put in a pot
      const from_fund = money_type === "expense" ? fundRef(raw.from_fund, ctx) : undefined;
      if (from_fund) return Object.assign(m, { from_fund });
      if (money_type === "expense") {
        const pot = potRef(raw.pot ?? raw.pot_id, ctx);
        return pot ? Object.assign(m, { pot }) : m;
      }
      // an income's split: real pots, one line each, never more than the income
      const split: { pot: string; amount: number }[] = [];
      let left = amount;
      for (const s of Array.isArray(raw.split) ? raw.split : []) {
        const pot = potRef(s && (s.pot ?? s.pot_id), ctx);
        const a = amountOf(s && s.amount);
        if (!pot || !(a > 0) || left <= 0) continue;
        const same = split.find((x) => x.pot === pot);
        const take = Math.round(Math.min(a, left) * 100) / 100;
        if (same) same.amount = Math.round((same.amount + take) * 100) / 100;
        else split.push({ pot, amount: take });
        left = Math.round((left - take) * 100) / 100;
      }
      return split.length ? Object.assign(m, { split }) : m;
    }
    case "note": {
      const body = longStr(raw.body);
      const title = str(raw.title, 120) || body.split("\n")[0].slice(0, 60);
      if (!title && !body) return null;
      return { type, title, body, tags: cleanTags(raw.tags) };
    }
    case "clip": {
      const text = longStr(raw.text, 10000);
      if (!text) return null;
      return { type, text, title: str(raw.title, 120) || undefined, tags: cleanTags(raw.tags) };
    }
    case "date": {
      const month = Math.round(num(raw.month));
      const day = Math.round(num(raw.day));
      const title = str(raw.title, 120);
      if (!title || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
      const y = Math.round(num(raw.year));
      return { type, title, date_kind: oneOf(raw.date_kind, ["birthday", "anniversary", "other"] as const, "other"), month, day, year: y >= 1900 && y <= 2200 ? y : null, person: str(raw.person, 80) || null };
    }
    case "fund": {
      const amount = Math.round(num(raw.amount) * 100) / 100;
      const from = str(raw.from ?? raw.person, 80);
      if (!from || !Number.isFinite(amount) || amount <= 0 || amount > 1e12) return null;
      const f: Action = { type, from, amount, purpose: str(raw.purpose, 60) || "Shopping", date: date(raw.date) || ctx.today, note: str(raw.note, 300) || undefined };
      const adds_to = fundRef(raw.adds_to, ctx);
      return adds_to && adds_to !== "new" ? Object.assign(f, { adds_to }) : f;
    }
    case "pot": {
      const name = str(raw.name, 60);
      if (!name) return null;
      const target = amountOf(raw.target);
      const opening = amountOf(raw.opening);
      const pot_type = oneOf(raw.pot_type ?? raw.kind, ["spend", "bills", "save", "debt"] as const, "spend");
      const p: Extract<Action, { type: "pot" }> = { type, name, pot_type, target: target > 0 ? target : null, target_date: pot_type === "save" || pot_type === "debt" ? date(raw.target_date) : null, rule: cleanRule(raw.rule) };
      return opening > 0 ? Object.assign(p, { opening }) : p;
    }
    case "pot_move": {
      const from = moveEnd(raw.from, ctx);
      const to = moveEnd(raw.to, ctx);
      const amount = amountOf(raw.amount);
      if (from === undefined || to === undefined || from === to || !(amount > 0)) return null;
      return { type, from, to, amount, date: date(raw.date) || ctx.today, note: str(raw.note, 200) || undefined };
    }
    case "owed": {
      const amount = amountOf(raw.amount);
      const who = str(raw.who ?? raw.person ?? raw.to, 80);
      if (!who || !(amount > 0)) return null;
      const owed_type = oneOf(raw.owed_type ?? raw.kind, ["keeping", "loan"] as const, "keeping");
      const o: Extract<Action, { type: "owed" }> = { type, owed_type, who, amount, date: date(raw.date) || ctx.today, note: str(raw.note, 300) || undefined };
      if (owed_type === "loan") o.due = date(raw.due);
      const account = oneOf(raw.account, ["cash", "bank", "card", "wallet", ""] as const, "");
      if (account) o.account = account;
      return o;
    }
    case "person": {
      const name = str(raw.name, 80);
      const relation = oneOf(raw.relation, RELATIONS, "other");
      // yourself isn't someone you know: About you is where that goes
      if (!name || relation === "me") return null;
      const p: Extract<Action, { type: "person" }> = { type, name, relation };
      const phone = str(raw.phone, 40);
      const notes = longStr(raw.notes ?? raw.note, 1000);
      const details = (Array.isArray(raw.details) ? raw.details : [])
        .map((d: any) => ({ label: str(d && d.label, 60), value: str(d && typeof d.value === "number" ? String(d.value) : d && d.value, 300) }))
        .filter((d: { label: string; value: string }) => d.label && d.value)
        .slice(0, 12);
      if (phone) p.phone = phone;
      if (notes) p.notes = notes;
      if (details.length) p.details = details;
      return p;
    }
    case "memory": {
      const text = str(raw.text, 500);
      if (!text) return null;
      // what's remembered goes with every conversation: a password or a key is kept as saved text
      if (hideSecrets(text) !== text) return { type: "clip", text, tags: [] };
      const until = date(raw.until);
      const m: Extract<Action, { type: "memory" }> = { type, text, memory_type: oneOf(raw.memory_type ?? raw.kind, MEMORY_TYPES, "fact") };
      const topic = str(raw.topic, 40).toLowerCase();
      const person = str(raw.person, 80);
      if (topic) m.topic = topic;
      if (until && until >= ctx.today) m.until = until;
      if (person) m.person = person;
      return m;
    }
    case "practice": {
      const minutes = Math.round(num(raw.minutes));
      if (!(minutes >= 1 && minutes <= 1440)) return null;
      const said = str(raw.interest, 80);
      const mine = ctx.interests || [];
      const byName = (n: string) => (n ? mine.find((i) => nudgeText(i.name) === nudgeText(n)) : undefined);
      const known = mine.find((i) => i.id === said) || byName(said) || byName(str(raw.name, 80));
      // (an id that isn't one of theirs is a mistake, never a new interest called that)
      const name = known ? known.name : str(raw.name, 80) || (/^[\w-]{12,}$/.test(said) && /\d/.test(said) ? "" : said);
      if (!name) return null;
      const d = date(raw.date) || ctx.today;
      const p: Extract<Action, { type: "practice" }> = { type, interest: known ? known.id : null, name, minutes, date: d > ctx.today ? ctx.today : d };
      const note = str(raw.note, 300);
      return note ? Object.assign(p, { note }) : p;
    }
    case "work": {
      const amount = amountOf(raw.amount);
      const minutes = Math.round(num(raw.minutes));
      const work_type = oneOf(raw.work_type ?? raw.kind, ["time", "payment"] as const, amount > 0 && !(minutes > 0) ? "payment" : "time");
      const said = str(raw.project, 80);
      const project = (ctx.projects || []).find((p) => p.id === said || nudgeText(p.name) === nudgeText(said));
      const d = date(raw.date) || ctx.today;
      const note = str(raw.note, 300);
      if (work_type === "payment") {
        if (!(amount > 0)) return null;
        // paid for work that isn't one of their projects: still money that came in
        if (!project) return { type: "money", money_type: "income", amount, category: "Freelance", note: note || undefined, date: d };
        return Object.assign({ type, project: project.id, work_type, amount, date: d }, note ? { note } : {});
      }
      if (!project || !(minutes >= 1 && minutes <= 1440)) return null;
      return Object.assign({ type, project: project.id, work_type, minutes, date: d > ctx.today ? ctx.today : d }, raw.billable === false ? { billable: false } : {}, note ? { note } : {});
    }
    case "change":
    case "update":
    case "edit": {
      // checked like the assistant's changes, against the records the app sent
      if (!ctx.get) return null;
      const c = cleanChange({ op: "update", id: raw.id, set: raw.set ?? raw.data ?? raw.fields }, { today: ctx.today, get: ctx.get });
      if ("error" in c || c.change.op !== "update") return null;
      return { type: "change", id: c.change.id, kind: c.change.kind, set: c.change.set, title: c.change.title };
    }
    case "remove":
    case "delete": {
      if (!ctx.get) return null;
      const c = cleanChange({ op: "remove", id: raw.id }, { today: ctx.today, get: ctx.get });
      if ("error" in c || c.change.op !== "remove") return null;
      return { type: "remove", id: c.change.id, kind: c.change.kind, title: c.change.title };
    }
    case "owed_move": {
      const owed = str(raw.owed ?? raw.id, 64);
      const amount = amountOf(raw.amount);
      if (!owed || !(ctx.owed || []).includes(owed) || !(amount > 0)) return null;
      return { type, owed, move: oneOf(raw.move, ["back", "more"] as const, "back"), amount, date: date(raw.date) || ctx.today, note: str(raw.note, 200) || undefined };
    }
    default:
      return null;
  }
}

export function cleanActions(raw: unknown, ctx: CaptureCtx, max = 20): Action[] {
  // one change or deletion per record: the first that names it
  const named = new Set<string>();
  const list = (Array.isArray(raw) ? raw : [])
    .map((a) => cleanAction(a, ctx))
    .filter((a): a is Action => !!a)
    .filter((a) => {
      if (a.type !== "change" && a.type !== "remove") return true;
      if (named.has(a.id)) return false;
      named.add(a.id);
      return true;
    })
    .slice(0, max);
  // "new" points at money given in this same capture; with none, or more than one, there's
  // nothing to point at
  const fresh = list.filter((a) => a.type === "fund" && !a.adds_to).length;
  if (fresh !== 1) for (const a of list) if ((a.type === "item" || a.type === "money") && a.from_fund === "new") delete a.from_fund;
  // the same for a pot made in this capture
  if (list.filter((a) => a.type === "pot").length !== 1) {
    for (const a of list) {
      if (a.type !== "money") continue;
      if (a.pot === "new") delete a.pot;
      if (a.split) {
        a.split = a.split.filter((s) => s.pot !== "new");
        if (!a.split.length) delete a.split;
      }
    }
    return list.filter((a) => a.type !== "pot_move" || (a.from !== "new" && a.to !== "new"));
  }
  return list;
}

// the step an owed_move action adds to the money with someone it names
export const owedMoveOf = (a: Extract<Action, { type: "owed_move" }>): OwedMove => Object.assign({ type: a.move, amount: a.amount, date: a.date }, a.note ? { note: a.note } : {});

// the move a "they gave more" action adds to the hisaab it names
export const fundMoveOf = (a: Extract<Action, { type: "fund" }>): FundMove => ({ type: "more", amount: a.amount, date: a.date, note: a.note });

export interface PersonRef {
  id: string;
  name: string;
  relation: Relation;
}

// what people call their own, in English and Roman Urdu -> the relation it is
const CALLED: Record<string, Relation> = {
  ...Object.fromEntries("mother father mom mum mama dad baba papa ammi ami amma abbu abu abba parents".split(" ").map((w) => [w, "parent" as const])),
  ...Object.fromEntries("brother sister bhai bhaiya behan behen baji apa".split(" ").map((w) => [w, "sibling" as const])),
  ...Object.fromEntries("biwi begum".split(" ").map((w) => [w, "wife" as const])),
  shohar: "husband",
  beta: "son",
  beti: "daughter",
};

// "wife", "my wife", "Ali" -> the matching person, if there is one: by name first, then by what
// they are to you, then by first name. Two people it could be is nobody: money, a birthday or a
// plan on the wrong person's page is worse than on none.
export const findPerson = (people: PersonRef[], ref?: string | null) => {
  const s = (ref || "").toLowerCase().replace(/\s+/g, " ").replace(/^(my|meri|mera|mere)\s+/, "").trim();
  if (!s) return null;
  const only = (list: PersonRef[]) => (list.length === 1 ? list[0] : undefined);
  const named = people.filter((p) => p.name.toLowerCase().trim() === s);
  if (named.length) return only(named) || null;
  const rel = (RELATIONS as readonly string[]).includes(s) ? s : CALLED[s];
  const first = s.split(" ")[0];
  return (rel && only(people.filter((p) => p.relation === rel))) || only(people.filter((p) => p.name.toLowerCase().trim().split(/\s+/)[0] === first)) || null;
};

export type Draft = { [K in Kind]: { kind: K; data: KindData[K] } }[Kind];

// A confirmed action -> the records it creates. ctx.fundOf turns from_fund ("new" or an id) into
// the id of the hisaab it belongs to (the apps create the new one first). More money on a hisaab
// you have creates nothing: the apps add fundMoveOf(action) to it.
// ctx.potOf does the same for pots; a split whose pot is gone is left out.
// ctx.interestOf gives the id of an interest made in the same capture, by its name.
export function actionToRecords(a: Action, ctx: { currency: string; people: PersonRef[]; fundOf?: (ref: string) => string | null; potOf?: (ref: string) => string | null; interestOf?: (name: string) => string | null; potColor?: number }): Draft[] {
  const fund = (ref?: string) => (ref && ctx.fundOf ? ctx.fundOf(ref) : null);
  const pot = (ref?: string) => (ref && ctx.potOf ? ctx.potOf(ref) : null);
  switch (a.type) {
    case "todo":
      return [{ kind: "todo", data: { title: a.title, due: a.due ?? null, time: a.time ?? null, done: false, priority: a.priority || "normal", notes: a.notes, repeat: null, tags: [] } }];
    case "item":
      return [{ kind: "item", data: Object.assign({ name: a.name, qty: a.qty, list: a.list, mode: a.mode, today: a.today, done: false }, fund(a.from_fund) ? { fund_id: fund(a.from_fund) } : {}) }];
    case "event": {
      const person = findPerson(ctx.people, a.person);
      return [{ kind: "event", data: Object.assign({ title: a.title, date: a.date, time: a.time ?? null, place: a.place, note: a.note, remind_min: a.remind_min ?? (a.time ? 60 : null) }, person ? { person_id: person.id } : {}) }];
    }
    case "reminder":
      return [{ kind: "reminder", data: { text: a.text, at: toEpoch(a.date, a.time), done: false } }];
    case "money": {
      const data = Object.assign({ type: a.money_type, amount: a.amount, currency: ctx.currency, category: a.category, note: a.note, date: a.date, account: "cash" as const }, fund(a.from_fund) ? { paid_from: fund(a.from_fund) } : {});
      if (!data.paid_from && a.money_type === "expense" && pot(a.pot)) Object.assign(data, { pot_id: pot(a.pot) });
      if (a.money_type === "income" && a.split) {
        const split: PotSplit[] = a.split.map((s) => ({ pot_id: pot(s.pot) as string, amount: s.amount })).filter((s) => !!s.pot_id);
        if (split.length) Object.assign(data, { split });
      }
      return [{ kind: "money", data }];
    }
    case "note":
      return [{ kind: "note", data: { title: a.title, body: a.body, tags: a.tags, pinned: false } }];
    case "clip":
      return [{ kind: "clip", data: { text: a.text, title: a.title, tags: a.tags, pinned: false, uses: 0 } }];
    case "date": {
      const person = findPerson(ctx.people, a.person);
      return [{ kind: "date", data: { title: a.title, kind: a.date_kind, month: a.month, day: a.day, year: a.year ?? null, person_id: person ? person.id : null, remind: [7, 1, 0] } }];
    }
    case "fund": {
      if (a.adds_to) return [];
      const person = findPerson(ctx.people, a.from);
      return [{ kind: "fund", data: { from: a.from, person_id: person ? person.id : null, purpose: a.purpose, amount: a.amount, currency: ctx.currency, date: a.date, notes: a.note, moves: [], closed: false } }];
    }
    case "pot": {
      const data: PotData = { name: a.name, type: a.pot_type, target: a.target ?? null, target_date: a.target_date ?? null, rule: a.rule ?? null, currency: ctx.currency, moves: [], archived: false };
      if (a.opening) data.opening = a.opening;
      if (typeof ctx.potColor === "number") data.color = ctx.potColor;
      return [{ kind: "pot", data }];
    }
    case "pot_move":
      return [];
    case "owed": {
      const person = findPerson(ctx.people, a.who);
      return [
        {
          kind: "owed",
          data: Object.assign(
            { type: a.owed_type, who: a.who, person_id: person ? person.id : null, amount: a.amount, currency: ctx.currency, date: a.date, account: a.account || ("cash" as const), due: a.owed_type === "loan" ? a.due ?? null : null, moves: [], closed: false },
            a.note ? { notes: a.note } : {},
          ),
        },
      ];
    }
    case "person":
      return [{ kind: "person", data: { name: a.name, relation: a.relation, phone: a.phone, notes: a.notes, details: a.details || [] } }];
    case "memory": {
      const person = findPerson(ctx.people, a.person);
      return [{ kind: "memory", data: Object.assign({ text: a.text, type: a.memory_type, topic: a.topic, until: a.until ?? null }, person ? { related_ids: [person.id] } : {}) }];
    }
    case "practice":
      return [{ kind: "practice", data: { interest_id: a.interest || (ctx.interestOf ? ctx.interestOf(a.name) : null), date: a.date, minutes: a.minutes, note: a.note } }];
    case "work":
      return [{ kind: "work_log", data: workLogOf(a) }];
    case "owed_move":
    case "change":
    case "remove":
      return [];
  }
}

// a work action as the log it makes (the apps save it the way the Work page does: a payment is
// also income in Money)
export const workLogOf = (a: Extract<Action, { type: "work" }>): WorkLogData =>
  a.work_type === "payment" ? { project_id: a.project, type: "payment", date: a.date, amount: a.amount, note: a.note } : { project_id: a.project, type: "time", date: a.date, minutes: a.minutes, billable: a.billable !== false, note: a.note };

// Save confirmed actions in the right order: someone new first (what else was said may be about
// them), a new interest, new money given to spend and a new pot, then
// what points at them, then more money on hisaabs you have and money moved between pots. create
// makes a record and gives its id; addMore adds a "they gave more" step to a hisaab; addPotMove adds
// a move to a pot; autoSplit gives an income with no split of its own the split your pots' rules
// make. Returns the ids made, in order.
export function saveActions(
  actions: Action[],
  ctx: {
    currency: string;
    people: PersonRef[];
    create: (kind: Kind, data: KindData[Kind]) => string;
    addMore: (fundId: string, move: FundMove) => void;
    addPotMove?: (potId: string, move: PotMove) => void;
    addOwedMove?: (owedId: string, move: OwedMove) => void;
    // time or a payment on a project, saved as the Work page saves it; gives its id
    logWork?: (data: WorkLogData) => string;
    // something you already have: changed (only the fields in set) or deleted
    update?: (id: string, kind: Kind, set: Record<string, unknown>) => void;
    remove?: (id: string, kind: Kind) => void;
    autoSplit?: (amount: number, date: string) => PotSplit[];
    potColor?: number;
  },
): string[] {
  const made: string[] = [];
  let fresh: string | null = null;
  let freshPot: string | null = null;
  const people = ctx.people.slice();
  const interests = new Map<string, string>();
  for (const a of actions) {
    if (a.type === "person") {
      for (const d of actionToRecords(a, ctx)) {
        const id = ctx.create(d.kind, d.data);
        made.push(id);
        people.push({ id, name: a.name, relation: a.relation });
      }
    }
    // practice on something new: it's added once, then each practice is on it
    if (a.type === "practice" && !a.interest && !interests.has(nudgeText(a.name))) {
      const id = ctx.create("interest", { name: a.name });
      made.push(id);
      interests.set(nudgeText(a.name), id);
    }
  }
  const interestOf = (name: string) => interests.get(nudgeText(name)) || null;
  ctx = Object.assign({}, ctx, { people });
  for (const a of actions) {
    if (!((a.type === "fund" && !a.adds_to) || a.type === "pot")) continue;
    for (const d of actionToRecords(a, ctx)) {
      const id = ctx.create(d.kind, d.data);
      made.push(id);
      if (a.type === "fund") fresh = fresh || id;
      else freshPot = freshPot || id;
    }
  }
  const fundOf = (ref: string) => (ref === "new" ? fresh : ref);
  const potOf = (ref: string) => (ref === "new" ? freshPot : ref);
  for (const a of actions) {
    if (a.type === "pot" || a.type === "person") continue;
    if (a.type === "work" && ctx.logWork) {
      made.push(ctx.logWork(workLogOf(a)));
      continue;
    }
    if (a.type === "fund") {
      if (a.adds_to) ctx.addMore(a.adds_to, fundMoveOf(a));
      continue;
    }
    if (a.type === "owed_move") {
      if (ctx.addOwedMove) ctx.addOwedMove(a.owed, owedMoveOf(a));
      continue;
    }
    if (a.type === "change") {
      if (ctx.update) ctx.update(a.id, a.kind, a.set);
      continue;
    }
    if (a.type === "remove") {
      if (ctx.remove) ctx.remove(a.id, a.kind);
      continue;
    }
    if (a.type === "pot_move") {
      const mv = potMoveFor(a.from === null ? null : potOf(a.from), a.to === null ? null : potOf(a.to), a.amount, a.date, a.note);
      if (mv && ctx.addPotMove) ctx.addPotMove(mv.pot_id, mv.move);
      continue;
    }
    for (const d of actionToRecords(a, Object.assign({}, ctx, { fundOf, potOf, interestOf }))) {
      if (d.kind === "money" && d.data.type === "income" && !d.data.split && !(a.type === "money" && a.split) && ctx.autoSplit) {
        const split = ctx.autoSplit(d.data.amount, d.data.date);
        if (split.length) d.data.split = split;
      }
      made.push(ctx.create(d.kind, d.data));
    }
  }
  return made;
}

// ---------- what capture is shown of what you already have ----------

// A record as capture sees it: its data with long text and long lists cut short (enough to name it
// and to check a change against it; the app checks a change again against the whole record when
// it saves), and when it was last saved.
export type CaptureRecord = { id: string; kind: Kind; data: any; updated_at: number };
const MAX_FIELD = 300;
const MAX_LIST = 12;
export function compactRecord(rec: { id: string; kind: Kind; data: any; updated_at?: number }): CaptureRecord {
  const cut = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") return v.length > MAX_FIELD ? v.slice(0, MAX_FIELD) : v;
    if (Array.isArray(v)) return depth > 2 ? [] : v.slice(-MAX_LIST).map((x) => cut(x, depth + 1));
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = cut(x, depth + 1);
      return o;
    }
    return v;
  };
  return { id: rec.id, kind: rec.kind, data: cut(rec.data, 0), updated_at: Number(rec.updated_at) || 0 };
}

// words that say what to do rather than what it's about, in English and Roman Urdu
const NOT_ABOUT = new Set(
  "the a an and or of to for in on at by with from my me i it its this that these those just now added add made make change changed set put fix edit update delete remove removed cancel was were is are be been has have had did do please pls instead not no yes last latest new old one ones thing entry record item rupee rupees rs pkr usd dollar dollars wala wali wale ka ki ke ko ne se mein main hai hain tha thi the kar karo kardo kar do diya diye abhi wo woh ye yeh aur ya bhi".split(" "),
);
const numbersIn = (s: string) => (s.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n > 0);
const numbersOf = (data: any): number[] => {
  const out: number[] = [];
  for (const k of ["amount", "price", "target", "opening", "minutes", "km", "litres", "rate"]) if (typeof data?.[k] === "number") out.push(data[k]);
  return out;
};

// What capture is shown of what you already have, so "the 1500 top-up I just added, make it 2000"
// or "delete the dentist on Friday" can name it: the ones saved most recently (newest first), then
// the ones that best match the words (a number in the text that is a record's amount counts a
// lot). At most `max`, deleted ones never. include: ids that must be there (what a proposal being
// changed is already about). A nudge the app made by itself isn't something you just added.
export function captureRecords<R extends { id: string; kind: Kind; data: any; updated_at?: number; deleted?: number | boolean }>(records: R[], text: string, opts: { now?: number; recent?: number; matches?: number; max?: number; include?: string[] } = {}): CaptureRecord[] {
  const now = opts.now ?? Date.now();
  const max = opts.max ?? 30;
  const live = records.filter((r) => r && !r.deleted && isKind(r.kind));
  const recentN = opts.recent ?? 12;
  const recent = live
    .filter((r) => now - (Number(r.updated_at) || 0) < 3 * 86400000 && !(r.kind === "nudge" && r.data?.created_by === "app"))
    .sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0))
    .slice(0, recentN);
  const tokens = Array.from(new Set(normalize(text).split(/[^a-z0-9\u0600-\u06ff]+/).filter((w) => w.length >= 3 && !NOT_ABOUT.has(w) && !/^\d+$/.test(w))));
  const nums = numbersIn(text);
  const scored: { r: R; score: number }[] = [];
  if (tokens.length || nums.length) {
    for (const r of live) {
      let score = 0;
      if (tokens.length) {
        const doc = recordDoc(r);
        for (const t of tokens) score += scoreDoc(doc, t) > 0 ? 10 + Math.min(10, scoreDoc(doc, t) / 5) : 0;
      }
      if (nums.length && numbersOf(r.data).some((n) => nums.includes(n))) score += 25;
      if (score > 0) scored.push({ r, score: score + Math.max(0, 5 - (now - (Number(r.updated_at) || 0)) / 86400000) });
    }
    scored.sort((a, b) => b.score - a.score);
  }
  const out: R[] = [];
  const seen = new Set<string>();
  const take = (r: R) => {
    if (out.length >= max || seen.has(r.id)) return;
    seen.add(r.id);
    out.push(r);
  };
  if (opts.include && opts.include.length) for (const r of live) if (opts.include.includes(r.id)) take(r);
  for (const r of recent) take(r);
  for (const h of scored.slice(0, opts.matches ?? 18)) take(h.r);
  return out.map(compactRecord);
}

// the records capture was shown, as what cleaning needs (cleanActions' ctx.get)
export function captureGetter(records: { id: string; kind: Kind; data: any }[]): (id: string) => Found | null {
  const byId = new Map<string, Found>();
  for (const r of records) if (r && typeof r.id === "string" && isKind(r.kind) && r.data && typeof r.data === "object") byId.set(r.id, { kind: r.kind, data: r.data });
  return (id) => byId.get(id) || null;
}

// the records capture was shown, one line each, for the AI: id, what it is, and how long ago it
// was saved ("just added" means the newest that fits)
// local: a moment as the owner's own day and time, for a server whose clock is in another place.
export function captureRecordLines(records: CaptureRecord[], opts: { currency: string; today: string; now?: number; local?: (ms: number) => { date: string; time: string } }): string[] {
  const now = opts.now ?? Date.now();
  const ago = (t: number) => {
    const m = Math.max(0, Math.round((now - t) / 60000));
    if (!t) return "";
    if (m < 2) return "saved just now";
    if (m < 60) return `saved ${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `saved ${h} h ago`;
    const d = Math.round(h / 24);
    return `saved ${d} day${d === 1 ? "" : "s"} ago`;
  };
  return records.map((r) => {
    const w = describeRecord(r.kind, r.data, { currency: opts.currency, today: opts.today, local: opts.local });
    const label = KIND_SPECS[r.kind] ? KIND_SPECS[r.kind].label : r.kind;
    return `id ${r.id}: ${label} · ${[w.title, w.detail, ago(r.updated_at)].filter(Boolean).join(" · ")}`;
  });
}
