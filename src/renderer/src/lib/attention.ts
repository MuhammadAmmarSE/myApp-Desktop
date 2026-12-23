// What needs attention (core's `attention`) on the computer: the records it reads, an icon for each
// part of the app, the words on a row, and where each one opens. The phone has the same, so both
// Todays show the same things in the same order.
import { useMemo } from "react";
import { AlarmClock, Briefcase, CalendarHeart, CarFront, Globe, HandCoins, Languages, Receipt, ShieldCheck, Sparkles, Target, Timer, TrendingDown, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { attention, type Attention, type AttentionArea, type AttentionItem, type AttentionOpen } from "@myapp/core";
import { useList } from "@/store/records";

const ICON: Record<AttentionArea, LucideIcon> = {
  todo: AlarmClock,
  bill: Receipt,
  renewal: Globe,
  car: CarFront,
  thing: ShieldCheck,
  date: CalendarHeart,
  project: Briefcase,
  work: Wallet,
  timer: Timer,
  loan: HandCoins,
  hisaab: Wallet,
  practice: Target,
  words: Languages,
  inbox: Sparkles,
  spending: TrendingUp,
};
export const attentionIcon = (it: { area: AttentionArea; tone: string }): LucideIcon => (it.area === "spending" && it.tone === "success" ? TrendingDown : ICON[it.area]);

// the car's name before its papers; how late beside a to-do; how long a timer has run
export function attentionText(it: AttentionItem): string {
  if (it.area === "car" && it.detail) return `${it.detail}: ${it.title}`;
  if ((it.area === "todo" && it.ids.length === 1) || it.area === "timer") return it.detail ? `${it.title} · ${it.detail}` : it.title;
  return it.title;
}

// the page an item opens on this app
export function attentionHref(o: AttentionOpen): string {
  switch (o.to) {
    case "todos":
      return o.tab ? `/todos?view=${o.tab}` : "/todos";
    case "work":
      return o.tab ? `/work?tab=${o.tab}` : "/work";
    case "project":
      return o.id ? `/work/${o.id}` : "/work";
    case "owed":
      return o.id ? `/owed/${o.id}` : "/money";
    case "fund":
      return o.id ? `/funds/${o.id}` : "/money";
    case "dates":
      return "/people";
    case "person":
      return o.id ? `/people?id=${o.id}` : "/people";
    case "plans":
      return "/calendar";
    case "review":
      return "/interests?tab=words";
    default:
      return `/${o.to}`;
  }
}

// every record what needs attention (and the briefing) reads
export function useAttentionWorld() {
  const todo = useList("todo");
  const money = useList("money");
  const date = useList("date");
  const person = useList("person");
  const event = useList("event");
  const reminder = useList("reminder");
  const car = useList("car");
  const car_log = useList("car_log");
  const thing = useList("thing");
  const domain = useList("domain");
  const server = useList("server");
  const owed = useList("owed");
  const fund = useList("fund");
  const item = useList("item");
  const project = useList("project");
  const work_log = useList("work_log");
  const interest = useList("interest");
  const practice = useList("practice");
  const word = useList("word");
  const note = useList("note");
  return useMemo(
    () => ({ todo, money, date, person, event, reminder, car, car_log, thing, domain, server, owed, fund, item, project, work_log, interest, practice, word, note }),
    [todo, money, date, person, event, reminder, car, car_log, thing, domain, server, owed, fund, item, project, work_log, interest, practice, word, note],
  );
}

// The ranked list for Today. `skip`: records the nudge card already shows.
export function useAttention(today: string, now: number, currency: string, online: boolean, skip?: string[]): Attention {
  const world = useAttentionWorld();
  const skipKey = (skip || []).join(",");
  const minute = Math.floor(now / 60000) * 60000;
  return useMemo(() => attention(world, { today, now: minute, currency, online, skip: skipKey ? skipKey.split(",") : [] }), [world, today, minute, currency, online, skipKey]);
}
