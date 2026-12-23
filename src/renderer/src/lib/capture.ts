// What Capture and Quick capture share: asking the server to sort out plain words, and how each
// proposed action is shown. The server cleans what the AI says; it is cleaned again here
// (core's cleanActions), shown, and only what you keep is saved. Besides new things, an action can
// change or delete something you already have ("the 1500 top-up I just added, make it 2000"): the
// records the words may be about go with the words, and only one of those can be changed. The words
// also go with a little of what the app knows (About you, the memories they touch, your projects and
// interests), and what it would add that's there already becomes a change to it, or is only said.
import { ArrowRightLeft, Banknote, BellRing, Bookmark, Brain, Briefcase, CalendarDays, Cake, CheckSquare, HandCoins, NotebookPen, PencilLine, PiggyBank, ShoppingCart, Timer, Trash2, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { captureGetter, changeWords, cleanActions, dayWord, describeRecord, KIND_SPECS, money, monthDay, newerCard, NEWER_ACTIONS, POT_TYPE_META, qtyLabel, ruleWords, settleCapture, time12, type Action, type ActionType, type CaptureKnows, type CaptureRecord, type Found, type PersonRef, type PotSplit, type PotType, type Rec } from "@myapp/core";
import { api } from "./api";
import { requestContext } from "./assistant";

export const ACTION_ICON: Record<ActionType, LucideIcon> = { todo: CheckSquare, item: ShoppingCart, event: CalendarDays, reminder: BellRing, money: Wallet, note: NotebookPen, clip: Bookmark, date: Cake, fund: HandCoins, pot: PiggyBank, pot_move: ArrowRightLeft, owed: Banknote, owed_move: Banknote, person: UserRound, memory: Brain, practice: Timer, work: Briefcase, change: PencilLine, remove: Trash2 };
export const ACTION_AREA: Record<ActionType, string> = { todo: "To-do", item: "List", event: "Calendar", reminder: "Reminder", money: "Money", note: "Note", clip: "Saved", date: "Date", fund: "Hisaab", pot: "New pot", pot_move: "Pots", owed: "With others", owed_move: "With others", person: "Person", memory: "Remember", practice: "Practice", work: "Work", change: "Change", remove: "Delete" };

// a hisaab still open, as Capture tells the server about it (left: what's with you, below 0 owed)
export type OpenFund = { id: string; from: string; purpose: string; left: number };
// one of your pots, as Capture tells the server about it (rule: it splits income by a rule)
export type OpenPot = { id: string; name: string; type: PotType; balance: number; rule?: boolean };
// your money with someone, as Capture tells the server about it (left: still with them)
export type OpenOwed = { id: string; who: string; type: "keeping" | "loan"; left: number };

// what the main window's records say about some words (lib/captureWorld.ts makes it)
export type CaptureWorld = { records: CaptureRecord[]; knows: CaptureKnows; people: Rec<"person">[]; memories: Rec<"memory">[] };
export const NO_WORLD: CaptureWorld = { records: [], knows: { profile: null, memories: [], projects: [], interests: [] }, people: [], memories: [] };

// a pot's name for a card: "new" = the pot made in the same capture, null = money not in a pot
export function potNameOf(actions: Action[], keep: boolean[], pots: OpenPot[]) {
  const fresh = actions.find((a, i) => a.type === "pot" && keep[i] !== false);
  return (ref: string | null) => {
    if (!ref) return "money not in a pot";
    if (ref === "new") return fresh && fresh.type === "pot" ? fresh.name : "the new pot";
    return pots.find((p) => p.id === ref)?.name || "a pot";
  };
}
export const EXAMPLES = [
  "Get milk, eggs and bread on the way home",
  "Ammi gave me 5000 for groceries: doodh, anday, atta",
  "Kal ammi ko doctor le jana hai 11 baje",
  "Pay electricity bill by Friday, paid 1,200 for fuel today",
  "Meeting with Bilal Monday 3pm at his office",
  "Save my car's chassis no: NZE161-0123456",
  "Remember: I don't take sugar in my tea",
  "What can you do for me?",
];

// whose money an action's hisaab is: "new" (given in the same capture) or an open one's id
export function whoseOf(actions: Action[], keep: boolean[], funds: OpenFund[]) {
  const fresh = actions.find((a, i) => a.type === "fund" && !a.adds_to && keep[i] !== false);
  return (ref?: string) => {
    if (!ref) return "";
    if (ref === "new") return fresh && fresh.type === "fund" ? `${fresh.from}'s` : "";
    const f = funds.find((x) => x.id === ref);
    return f ? `${f.from}'s` : "";
  };
}

// the words a card shows, and which field the title edits ("" = it can't be edited here: a change
// or a delete of something you have). rules: how an income with no split of its own is split by
// your pots' rules ([] = not split); true = it is, but the split isn't known here. saved: something
// you already have, as it is now; projects: yours, by id; area: the card's label when it isn't the
// action's own
export function describe(
  a: Action,
  currency: string,
  whose: (ref?: string) => string = () => "",
  potName: (ref: string | null) => string = () => "a pot",
  rules: (amount: number) => PotSplit[] | true = () => [],
  owed: OpenOwed[] = [],
  saved: (id: string) => Found | null = () => null,
  projects: CaptureKnows["projects"] = [],
): { title: string; edit: string; detail: string; area?: string } {
  const theirs = (ref?: string) => (whose(ref) ? ` · with ${whose(ref)} money` : "");
  const splitWords = (sp: { name: string; amount: number }[]) => sp.map((x) => `${x.name} ${money(x.amount, currency)}`).join(", ");
  switch (a.type) {
    case "todo":
      return { title: a.title, edit: "title", detail: [a.due ? dayWord(a.due) : "No date", a.time ? time12(a.time) : "", a.priority === "high" ? "High priority" : ""].filter(Boolean).join(" · ") };
    case "item":
      return { title: qtyLabel(a.name, a.qty), edit: "name", detail: `${a.list === "grocery" ? "Grocery" : "Shopping"} · ${a.mode === "online" ? "order online" : a.today ? "buy today" : "buy later"}${theirs(a.from_fund)}` };
    case "event":
      return { title: a.title, edit: "title", detail: [dayWord(a.date), a.time ? time12(a.time) : "", a.place || "", a.person ? `with ${a.person}` : ""].filter(Boolean).join(" · ") };
    case "reminder":
      return { title: a.text, edit: "text", detail: `${dayWord(a.date)} at ${time12(a.time)}` };
    case "money": {
      let pots = "";
      if (a.money_type === "expense" && a.pot) pots = ` · from ${potName(a.pot)}`;
      else if (a.money_type === "income" && a.split) pots = ` · into ${splitWords(a.split.map((x) => ({ name: potName(x.pot), amount: x.amount })))}`;
      else if (a.money_type === "income") {
        const auto = rules(a.amount);
        if (auto === true) pots = " · split by your pots' rules";
        else if (auto.length) pots = ` · by your rules: ${splitWords(auto.map((x) => ({ name: potName(x.pot_id), amount: x.amount })))}`;
      }
      return { title: a.note || a.category, edit: "note", detail: `${a.money_type === "income" ? "Earned" : "Spent"} ${money(a.amount, currency)} · ${a.category} · ${dayWord(a.date)}${theirs(a.from_fund)}${pots}` };
    }
    case "note":
      return { title: a.title, edit: "title", detail: a.body.slice(0, 120) };
    case "clip":
      return { title: a.title || a.text, edit: a.title ? "title" : "text", detail: a.tags.length ? a.tags.map((t) => `#${t}`).join(" ") : "Saved text" };
    case "date":
      return { title: a.title, edit: "title", detail: [monthDay(a.month, a.day), a.year ? String(a.year) : "", a.person ? `for ${a.person}` : "", "every year"].filter(Boolean).join(" · ") };
    case "fund":
      return a.adds_to
        ? { title: a.purpose, edit: "purpose", detail: `${a.from} gave ${money(a.amount, currency)} more, on ${whose(a.adds_to) || "their"} hisaab · ${dayWord(a.date)}` }
        : { title: a.purpose, edit: "purpose", detail: `${a.from} gave you ${money(a.amount, currency)} to spend · ${dayWord(a.date)} · not your own money` };
    case "pot": {
      const meta = POT_TYPE_META[a.pot_type];
      return {
        title: a.name,
        edit: "name",
        detail: [`${meta.name} pot`, a.target ? `${meta.target.toLowerCase()} ${money(a.target, currency)}` : "", a.target_date ? `by ${dayWord(a.target_date)}` : "", a.rule ? ruleWords(a.rule, currency).toLowerCase() : "", a.opening ? `${money(a.opening, currency)} already in it` : ""].filter(Boolean).join(" · "),
      };
    }
    case "pot_move":
      return { title: a.note || "Move money", edit: "note", detail: `${money(a.amount, currency)}: ${potName(a.from)} → ${potName(a.to)} · ${dayWord(a.date)}` };
    case "owed":
      return a.owed_type === "loan"
        ? { title: a.who, edit: "who", detail: [`Lent ${money(a.amount, currency)}`, dayWord(a.date), a.due ? `back by ${dayWord(a.due)}` : "", "still your money"].filter(Boolean).join(" · ") }
        : { title: a.who, edit: "who", detail: `Has ${money(a.amount, currency)} of yours to keep · ${dayWord(a.date)} · still your money` };
    case "owed_move": {
      const o = owed.find((x) => x.id === a.owed);
      const who = o ? o.who : "them";
      const loan = o && o.type === "loan";
      const word = a.move === "more" ? (loan ? `Lent ${who} ${money(a.amount, currency)} more` : `Gave ${who} ${money(a.amount, currency)} more to keep`) : loan ? `${who} paid back ${money(a.amount, currency)}` : `Took ${money(a.amount, currency)} from what ${who} has`;
      const after = o ? (a.move === "more" ? o.left + a.amount : Math.max(0, o.left - a.amount)) : null;
      return { title: a.note || who, edit: "note", detail: [word, dayWord(a.date), after != null ? `${money(after, currency)} left with ${who}` : ""].filter(Boolean).join(" · ") };
    }
    case "person":
    case "memory":
    case "practice":
    case "work":
      return newerCard(a, { currency, projectOf: (id) => projects.find((p) => p.id === id) });
    case "change": {
      const was = saved(a.id);
      return { title: a.title, edit: "", area: `Change · ${KIND_SPECS[a.kind].label}`, detail: changeWords(a.kind, was ? was.data : null, a.set, { currency }) };
    }
    case "remove": {
      const was = saved(a.id);
      const w = was ? describeRecord(a.kind, was.data, { currency }).detail : "";
      return { title: a.title, edit: "", area: `Delete · ${KIND_SPECS[a.kind].label}`, detail: ["Will be deleted", w].filter(Boolean).join(" · ") };
    }
  }
}

// speak / speak_done: when you said it, a line to read aloud (ending with "shall I save it?") and
// what to say once it's saved, both in your language
// already: what it would have added that's there already, in words
export type CaptureResult = { summary: string; reply: string; assistant: boolean; actions: Action[]; already: string[]; speak?: string; speak_done?: string };

// revise: what was proposed for this text and what you said about it ("make it 30,000"): the whole
// result comes back with the change made. world: what you already have that the words may be about
// (a change or a delete can only name one of those), and what the app knows that helps read them
export async function sortOut(
  text: string,
  ctx: { currency: string; people: PersonRef[]; funds?: OpenFund[]; pots?: OpenPot[]; owed?: OpenOwed[]; world?: CaptureWorld; spoken?: boolean },
  revise?: { actions: Action[]; correction: string },
): Promise<CaptureResult> {
  const funds = (ctx.funds || []).slice(0, 20);
  const pots = (ctx.pots || []).slice(0, 30);
  const owed = (ctx.owed || []).slice(0, 20);
  const { records: all, knows, people, memories } = ctx.world || NO_WORLD;
  const records = all.slice(0, 30);
  const { today, time, weekday, tz } = requestContext();
  const r = await api<{ summary?: string; reply?: string; assistant?: boolean; actions?: Action[]; speak?: string; speak_done?: string }>(
    "POST",
    "/ai/capture",
    {
      text,
      revise,
      context: {
        today,
        time,
        weekday,
        tz,
        // the cards this version can save that an older one couldn't
        accepts: NEWER_ACTIONS,
        ...knows,
        currency: ctx.currency,
        people: ctx.people.map((p) => ({ name: p.name, relation: p.relation })),
        funds,
        pots: pots.map((p) => ({ id: p.id, name: p.name, type: p.type, balance: p.balance })),
        owed,
        records,
        spoken: ctx.spoken === true,
      },
    },
    { timeoutMs: 60000 },
  );
  const clean = cleanActions(r.actions, { today, funds: funds.map((f) => f.id), pots: pots.map((p) => p.id), owed: owed.map((o) => o.id), interests: knows.interests, projects: knows.projects, get: captureGetter(records) });
  const { actions, already } = settleCapture(clean, { people, memories, today });
  return {
    actions,
    already,
    summary: typeof r.summary === "string" ? r.summary : "",
    reply: typeof r.reply === "string" ? r.reply.trim() : "",
    assistant: r.assistant === true,
    speak: typeof r.speak === "string" ? r.speak : undefined,
    speak_done: typeof r.speak_done === "string" ? r.speak_done : undefined,
  };
}

// what you typed, kept so it can be run again (newest first, no repeats)
export const remember = (list: string[], text: string, max = 8) => [text, ...list.filter((t) => t !== text)].slice(0, max);

// what a save says: "Saved", "Saved 3 things", and how many changes or deletes couldn't be made
// (what they were about isn't here any more)
export function savedWord(n: number, missed = 0) {
  if (!missed) return n === 1 ? "Saved" : `Saved ${n} things`;
  const lost = `${missed === 1 ? "One was" : `${missed} were`} not here any more`;
  if (n > 0) return `Saved ${n === 1 ? "1 thing" : `${n} things`}. ${lost}`;
  return missed === 1 ? "Not saved: it isn't here any more" : "Not saved: those aren't here any more";
}
