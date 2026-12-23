// Everything the app stores is a record: { id, kind, data, created_at, updated_at, deleted }.
// One shape for every kind keeps sync simple (the server stores and returns records without
// knowing their fields) and lets a new kind ship without a server migration. Each kind's data
// is typed here, once, for the Android app, the desktop app and the server.

export const KINDS = [
  "todo",
  "item",
  "note",
  "clip",
  "person",
  "date",
  "money",
  "event",
  "reminder",
  "car",
  "car_log",
  "thing",
  "project",
  "client",
  "work_log",
  "server",
  "domain",
  "interest",
  "practice",
  "word",
  "media",
  "wish",
  "memory",
  "fund",
  "pot",
  "owed",
  "nudge",
  "profile",
] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (k: unknown): k is Kind => typeof k === "string" && (KINDS as readonly string[]).includes(k);

export type Repeat = "daily" | "weekly" | "monthly" | null;

export interface TodoData {
  title: string;
  notes?: string;
  due?: string | null; // YYYY-MM-DD, local
  time?: string | null; // HH:mm, local
  done: boolean;
  done_at?: number | null;
  priority?: "high" | "normal";
  repeat?: Repeat;
  tags?: string[];
  rank?: number | null; // where you dragged it within its day (or among those with no date); lower first
}

// A grocery or shopping list entry. "Buy today" = mode store + today; "Order online" = mode online.
export interface ItemData {
  name: string;
  qty?: string;
  list: "grocery" | "shopping";
  mode: "store" | "online";
  today: boolean;
  done: boolean;
  done_at?: number | null;
  link?: string;
  note?: string;
  price?: number | null;
  regular?: boolean; // shows in Regulars, to add again in one tap
  money_id?: string | null; // the expense saved when it was bought
  fund_id?: string | null; // to buy with money someone gave you (a fund): what it costs comes off it
}

export interface NoteData {
  title: string;
  body: string;
  pinned?: boolean;
  tags: string[];
}

// Text kept to use later: an address, an account number, a command, a reply.
export interface ClipData {
  title?: string;
  text: string;
  tags: string[];
  pinned?: boolean;
  uses?: number;
}

export const RELATIONS = ["me", "wife", "husband", "son", "daughter", "parent", "sibling", "family", "friend", "work", "other"] as const;
export type Relation = (typeof RELATIONS)[number];

export interface PersonData {
  name: string;
  relation: Relation;
  phone?: string;
  notes?: string;
  details?: { label: string; value: string }[]; // sizes, likes, gift ideas...
}

// A date that comes back every year (birthday, anniversary) -- month/day, optional year.
export interface DateData {
  title: string;
  kind: "birthday" | "anniversary" | "other";
  month: number; // 1-12
  day: number; // 1-31
  year?: number | null;
  person_id?: string | null;
  remind: number[]; // days before: [7, 1, 0]
}

export interface MoneyData {
  type: "expense" | "income";
  amount: number;
  currency: string;
  category: string;
  note?: string;
  date: string; // YYYY-MM-DD
  account?: "cash" | "bank" | "card" | "wallet";
  recurring?: "monthly" | null;
  // spent out of money someone gave you (a fund's id): it comes off their money, not yours, so it
  // isn't in your own totals
  paid_from?: string | null;
  // what's left of a fund kept as your income, or what you spent over it covered yourself (the
  // fund's id): yours, counted like any money
  settles?: string | null;
  // your own spending out of one of your pots (a pot's id); never set with paid_from
  pot_id?: string | null;
  // your own income given jobs: how much of it went into which pot. What isn't split is money not
  // in a pot
  split?: PotSplit[];
}

export interface EventData {
  title: string;
  date: string; // YYYY-MM-DD
  time?: string | null; // HH:mm
  place?: string;
  note?: string;
  person_id?: string | null;
  remind_min?: number | null; // minutes before
}

export interface ReminderData {
  text: string;
  at: number; // epoch ms
  done: boolean;
  done_at?: number | null;
}

// My car: the car itself, and its log (fuel fill-ups, services, papers). The log's costs are
// also saved in Money (money_id) so spending stays in one place.
export interface CarData {
  name: string; // what you call it: "Corolla"
  plate?: string;
  model?: string; // make, model and year, as you'd say it
  fuel?: "petrol" | "diesel" | "hybrid" | "electric" | "cng";
  odometer?: number; // km, the last reading you gave
  [k: string]: unknown;
}
export type CarLogType = "fuel" | "service" | "paper";
export const CAR_PAPERS = ["Insurance", "Registration", "Token tax", "Driving licence", "Fitness", "Other"] as const;
export const CAR_SERVICES = ["Oil change", "Tuning", "Tyres", "Battery", "Brakes", "AC", "Wash", "Other"] as const;
export interface CarLogData {
  car_id?: string;
  type: CarLogType | string;
  date: string; // YYYY-MM-DD: filled up, serviced, or (paper) renewed
  amount?: number | null; // what it cost
  odometer?: number | null; // km on the clock then
  litres?: number | null; // fuel
  full?: boolean; // fuel: filled to full (km per litre is worked out between full fills)
  title?: string; // service: "Oil change"; paper: "Insurance"
  number?: string; // paper: policy or document number
  notes?: string;
  next_date?: string | null; // service: next due; paper: expires
  next_km?: number | null; // service: next due at this reading
  remind?: number[]; // paper: days before it expires [30, 7, 1]
  money_id?: string | null; // the expense saved in Money for it
  [k: string]: unknown;
}
// My things: what you own, where and when you bought it, and its warranty. A price can also be
// saved in Money (money_id), when the purchase is recent enough to belong there.
export const THING_CATEGORIES = ["Phone", "Laptop", "Electronics", "Appliance", "Furniture", "Watch", "Tools", "Other"] as const;
export interface ThingData {
  name: string;
  category?: string;
  brand?: string; // brand and model, as you'd say it
  serial?: string;
  bought_on?: string | null; // YYYY-MM-DD
  price?: number | null;
  shop?: string;
  receipt_no?: string;
  warranty_until?: string | null; // YYYY-MM-DD, the last day it's covered
  remind?: number[]; // days before the warranty ends that a reminder rings [30, 7]
  notes?: string;
  gone?: boolean; // sold, given away or thrown out: kept for the record, out of the way
  money_id?: string | null; // the expense saved in Money for it
  [k: string]: unknown;
}

// Work: projects (for a client or your own), the time spent and payments on them, the clients,
// and the servers and domains they run on. A payment can also be income in Money (money_id).
// Passwords and keys never go here: a server keeps its address and who you log in as, not how.
export const PROJECT_STATUSES = ["idea", "active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export interface ProjectData {
  name: string;
  client_id?: string | null;
  status: ProjectStatus | string;
  rate?: number | null; // what an hour is worth (rate_unit hour), or the whole job (fixed)
  rate_unit?: "hour" | "fixed";
  currency?: string;
  start?: string | null; // YYYY-MM-DD
  due?: string | null; // YYYY-MM-DD, when it should be finished
  repo?: string; // where the code lives
  url?: string; // where it's live
  server_id?: string | null; // the server it runs on (its domains can say too)
  claude_session?: string; // the Claude Code session that works on it (its claude.ai/code link)
  notes?: string;
  pinned?: boolean;
  timer_from?: number | null; // a timer running since then (epoch ms); stopping it logs the time
  [k: string]: unknown;
}
export interface ClientData {
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  rate?: number | null; // usual hourly rate, offered for new projects
  notes?: string;
  past?: boolean; // no longer working together: kept, out of the way
  [k: string]: unknown;
}
export interface WorkLogData {
  project_id?: string | null;
  type: "time" | "payment" | string;
  date: string; // YYYY-MM-DD
  minutes?: number | null; // time
  billable?: boolean; // time: counts towards what the client owes (default yes)
  amount?: number | null; // payment received
  note?: string;
  money_id?: string | null; // payment: the income saved in Money
  [k: string]: unknown;
}
export interface ServerData {
  name: string;
  provider?: string; // who hosts it: "Hetzner", "AWS"...
  host?: string; // address or IP
  user?: string; // who you log in as (never the password)
  os?: string;
  cost?: number | null; // a month
  renews_on?: string | null; // YYYY-MM-DD, next bill
  remind?: number[]; // days before it renews that a reminder rings
  notes?: string; // what runs on it
  gone?: boolean; // shut down: kept, out of the way
  [k: string]: unknown;
}
export interface DomainData {
  name: string; // example.com
  registrar?: string;
  expires_on?: string | null; // YYYY-MM-DD
  auto_renew?: boolean;
  cost?: number | null; // a year
  project_id?: string | null;
  server_id?: string | null;
  remind?: number[]; // days before it expires [30, 7, 1]
  notes?: string;
  gone?: boolean; // let it go: kept, out of the way
  [k: string]: unknown;
}

// Interests: what you practise (a language, an instrument, a sport) and how often, words to
// remember (flashcards), games, books and shows, and things you'd like one day.
export interface InterestData {
  name: string;
  goal_min?: number | null; // minutes a week you'd like to spend on it
  time?: string | null; // HH:mm you like to practise: a goal falling behind is brought up then
  notes?: string;
  archived?: boolean;
  [k: string]: unknown;
}
export interface PracticeData {
  interest_id?: string | null;
  date: string; // YYYY-MM-DD
  minutes: number;
  note?: string;
  [k: string]: unknown;
}
export interface WordData {
  interest_id?: string | null; // which language (or subject) it belongs to
  term: string;
  meaning: string;
  say?: string; // how it sounds, in your letters
  example?: string;
  box?: number; // 0..5: how well you know it (each right answer moves it up, a wrong one back to 0)
  due?: string | null; // YYYY-MM-DD: when it comes up again
  right?: number;
  wrong?: number;
  [k: string]: unknown;
}
export const MEDIA_TYPES = ["game", "book", "show", "movie", "course", "other"] as const;
export const MEDIA_STATUSES = ["want", "doing", "done", "dropped"] as const;
export interface MediaData {
  name: string;
  type: (typeof MEDIA_TYPES)[number] | string;
  status: (typeof MEDIA_STATUSES)[number] | string;
  platform?: string; // where: PlayStation, Netflix, Kindle...
  progress?: string; // "Season 2, ep 4", "page 120", "chapter 6"
  rating?: number | null; // 1..5 stars
  started_on?: string | null;
  finished_on?: string | null;
  notes?: string;
  [k: string]: unknown;
}
export interface WishData {
  name: string;
  price?: number | null;
  link?: string;
  priority?: "high" | "normal" | "low";
  notes?: string;
  got?: boolean;
  got_on?: string | null;
  money_id?: string | null; // the expense saved when you got it
  thing_id?: string | null; // and the entry in My things
  [k: string]: unknown;
}

// Something the assistant knows about you that isn't a record of its own: a preference, a routine,
// a fact worth remembering ("I work from home on Fridays", "Sara doesn't eat beef"). You see, change
// and delete them in the app; the assistant proposes new ones and you save them, like any change.
// These are also the context the assistant brings to each new conversation: the ones most relevant
// to what you ask first (nudges.ts rankMemories), each with what it's about and when it was true.
// what sort of thing a memory is: how you like things, a fact about your life, something you do
// regularly, something you're working towards, something you decided, or something true only for a
// while (give it an `until`)
export const MEMORY_TYPES = ["preference", "fact", "routine", "goal", "decision", "temporary"] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

export interface MemoryData {
  text: string;
  topic?: string; // a word or two to group by: "work", "family", "food"
  related_ids?: string[]; // records it's about (a person, a project)
  date?: string | null; // YYYY-MM-DD: when it was said or became true
  type?: MemoryType | null; // none: an older memory, read as a fact
  until?: string | null; // YYYY-MM-DD: true up to this day; after it, it no longer applies
  pinned?: boolean; // always in the assistant's mind (only you pin; the assistant never does)
  [k: string]: unknown;
}

// Money someone gave you to spend for them: "Mother gave me 5000 for groceries". What you buy with
// it (list items and expenses with paid_from) comes off it instead of your own money. When it's
// done, what's left is returned or kept (kept = your income), and if you spent more than they
// gave, they pay you back or you cover it (covered = your spending). Its hisaab is all in one place.
export type FundMoveType = "more" | "returned" | "kept" | "paid_back" | "covered";
export interface FundMove {
  type: FundMoveType; // more: they gave more; returned / kept: what was left; paid_back / covered: what you spent over
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string;
  money_id?: string | null; // kept: the income in Money; covered: the expense in Money
}
export interface FundData {
  from: string; // who gave it, as you call them: "Mother"
  person_id?: string | null;
  purpose: string; // what for: "Groceries"
  amount: number; // what they gave first
  currency?: string;
  date: string; // YYYY-MM-DD, when they gave it
  notes?: string;
  moves?: FundMove[];
  closed?: boolean; // settled: nothing left with you and nothing owed
  closed_on?: string | null;
  [k: string]: unknown;
}

// Pots: your own money given jobs (envelope budgeting). Money you earn can be split into pots
// ("100,000 for personal spending, 100,000 for the loan"), what you spend can come out of one, and
// money can be moved between them. A pot keeps its balance from month to month, like an envelope,
// and your overall totals don't change: pots are a second way of looking at the same money.
export type PotType = "spend" | "bills" | "save" | "debt";
// how much of each income a pot gets on its own (the split is filled in for you; you can change it)
// percent: that share of the income; fixed: that amount; fill: what it still needs this month
export interface PotRule {
  kind: "percent" | "fixed" | "fill";
  value?: number;
}
export interface PotSplit {
  pot_id: string;
  amount: number;
}
// money moved into this pot or out of it; other is the pot it came from or went to, null = money
// not in a pot. A move between two pots is kept on one of them only (the one it left).
export interface PotMove {
  dir: "in" | "out";
  other: string | null;
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string;
}
export interface PotData {
  name: string;
  type: PotType;
  // spend: a monthly limit; bills: what's needed each month; save: the goal; debt: what you owe
  target?: number | null;
  target_date?: string | null; // save / debt: by when
  rule?: PotRule | null;
  opening?: number | null; // money already in it when you made it
  currency?: string;
  color?: number; // its colour, a slot of the pot palette (kept, so it never changes with order)
  order?: number;
  archived?: boolean;
  moves?: PotMove[];
  notes?: string;
  [k: string]: unknown;
}

// Your own money with someone else: kept with them ("Abu has 150,000 of mine; I take from it when
// I need it") or lent to them ("Ali borrowed 20,000; he'll pay it back"). It's still yours, so it
// is never your spending and the month's totals don't change: Money shows how much of your money
// is with others. Only forgiving what's left of a loan becomes spending (an expense in Money).
export type OwedType = "keeping" | "loan";
export type OwedMoveType = "more" | "back" | "forgave";
export interface OwedMove {
  id?: string; // to take one back exactly
  type: OwedMoveType; // more: you gave them more; back: you took some / they paid some back; forgave: you let the rest go
  amount: number;
  date: string; // YYYY-MM-DD
  account?: MoneyData["account"]; // where it went from, or came back to
  note?: string;
  money_id?: string | null; // forgave: the expense in Money
}
export interface OwedData {
  type: OwedType;
  who: string; // as you call them: "Abu"
  person_id?: string | null;
  amount: number; // what you gave them first
  currency?: string;
  date: string; // YYYY-MM-DD, when they got it
  account?: MoneyData["account"]; // where it came from
  due?: string | null; // a loan: when they said they'd pay it back
  notes?: string;
  moves?: OwedMove[];
  closed?: boolean; // all of it back (or let go)
  closed_on?: string | null;
  [k: string]: unknown;
}

// A nudge: something the app or the assistant brings up at the right moment ("Pay rent was due
// yesterday", "Sara's birthday is on Saturday: anything to get?"). It shows in the assistant and
// as one card on Today, and can ring as a notification at due_at. The app's own daily check makes
// most of them (created_by app, with a key so the same one is never made twice); the assistant
// can propose one like any other change. Done, snoozed or dismissed, it stays until you clear the
// history. Never holds a password or a key (hideSecrets).
export const NUDGE_KINDS = ["message", "reminder", "question"] as const;
export type NudgeKind = (typeof NUDGE_KINDS)[number];
export const NUDGE_STATUSES = ["pending", "seen", "done", "snoozed", "dismissed"] as const;
export type NudgeStatus = (typeof NUDGE_STATUSES)[number];
// what a nudge is about, for the per-category switches
export const NUDGE_CATEGORIES = ["todos", "events", "dates", "money", "hisaab", "loans", "practice", "assistant"] as const;
export type NudgeCategory = (typeof NUDGE_CATEGORIES)[number];
// About you: one record for the whole account (id "profile_me"), so the assistant and every device know
// what to call you, how you like answers and what your day looks like. Nothing in it is required.
export const PROFILE_ID = "profile_me"; // ids are 8 to 64 characters (the server checks)
export const WORK_DAYS = ["mon-fri", "mon-sat", "sun-thu", "all"] as const;
export type WorkDays = (typeof WORK_DAYS)[number];
// the parts of a briefing ("Brief me"), in the order they're told
export const BRIEF_PARTS = ["today", "late", "renewals", "money", "coming", "work", "learning"] as const;
export type BriefPart = (typeof BRIEF_PARTS)[number];
export interface ProfileData {
  name?: string; // what to call you
  about?: string; // a line or two: what you do, what matters
  city?: string;
  languages?: string; // "English, Urdu, Roman Urdu"
  reply?: "short" | "normal" | "detailed"; // how long answers should be
  day_start?: string | null; // HH:mm: when your day starts (the morning nudges move with it)
  day_end?: string | null; // HH:mm: when it ends (quiet hours can follow: from here to day_start)
  work_start?: string | null; // HH:mm
  work_end?: string | null; // HH:mm (may be after midnight: 00:00)
  work_days?: WorkDays | null;
  brief_skip?: BriefPart[] | null; // parts left out of your briefing (none: you hear all of them)
  [k: string]: unknown;
}

export interface NudgeData {
  text: string;
  kind: NudgeKind;
  due_at: number; // epoch ms: when it should come up
  priority: "high" | "normal" | "low";
  status: NudgeStatus;
  snooze_until?: number | null; // snoozed: when it comes back
  reason?: string; // why it came up, in a line
  related_ids?: string[]; // the records it's about ("Open the record")
  created_by: "app" | "assistant";
  category?: NudgeCategory;
  key?: string; // the app's check: what made it ("todo-overdue:<id>:<due>"), so it's made once
  done_at?: number | null; // when it was done or dismissed
  [k: string]: unknown;
}

export interface KindData {
  todo: TodoData;
  item: ItemData;
  note: NoteData;
  clip: ClipData;
  person: PersonData;
  date: DateData;
  money: MoneyData;
  event: EventData;
  reminder: ReminderData;
  car: CarData;
  car_log: CarLogData;
  thing: ThingData;
  project: ProjectData;
  client: ClientData;
  work_log: WorkLogData;
  server: ServerData;
  domain: DomainData;
  interest: InterestData;
  practice: PracticeData;
  word: WordData;
  media: MediaData;
  wish: WishData;
  memory: MemoryData;
  fund: FundData;
  pot: PotData;
  owed: OwedData;
  nudge: NudgeData;
  profile: ProfileData;
}

export interface Rec<K extends Kind = Kind> {
  id: string;
  kind: K;
  data: KindData[K];
  created_at: number;
  updated_at: number;
  deleted: 0 | 1;
}

// The largest record the server accepts (a long note fits many times over).
export const MAX_RECORD_BYTES = 256 * 1024;

export const EXPENSE_CATEGORIES = [
  "Groceries",
  "Food & dining",
  "Fuel",
  "Car",
  "Bills & utilities",
  "Home",
  "Family",
  "Kids",
  "Health",
  "Shopping",
  "Gadgets",
  "Education",
  "Travel",
  "Gifts",
  "Charity",
  "Loans & debt",
  "Other",
] as const;
export const INCOME_CATEGORIES = ["Salary", "Freelance", "Business", "Gift", "Refund", "Other"] as const;
