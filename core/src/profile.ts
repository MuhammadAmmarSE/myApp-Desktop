// About you (the `profile` record): what to call you, how you like answers, and your day. The
// assistant reads it every conversation; nudges move with your day (a day that starts at noon gets
// its "morning" nudges after noon) and quiet hours can follow it (from the end of your day to its
// start). Everything here is optional: with nothing set, the app behaves as it always has.
import { isValidTime } from "./dates";
import { BRIEF_PARTS, PROFILE_ID, type BriefPart, type ProfileData, type WorkDays } from "./kinds";
import type { NudgeSettings } from "./nudges";

type R = { id: string; kind: string; data: any; deleted?: unknown };

// the one profile among the records (by its fixed id, or the newest if an old copy has another)
export function profileOf(records: R[]): ProfileData | null {
  let found: R | null = null;
  for (const r of records) {
    if (r.kind !== "profile" || r.deleted) continue;
    if (r.id === PROFILE_ID) return r.data as ProfileData;
    found = r;
  }
  return found ? (found.data as ProfileData) : null;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (m: number) => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
const time = (v: unknown): string | null => (typeof v === "string" && isValidTime(v) ? v : null);

// "9 am", "12:30 pm", "midnight", "noon"
export function clockWords(t: string): string {
  const m = minutes(t);
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  const h = Math.floor(m / 60) % 12 || 12;
  const mm = m % 60;
  return `${h}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${m < 720 ? "am" : "pm"}`;
}

// A rule's morning time moved with your day: rules are written for a day starting at 9, so with a
// day that starts at noon, 10:00 becomes 13:00. Evening times (from noon on) stay as they are.
export const BASE_DAY_START = "09:00";
export function dayTime(rule: string, dayStart?: string | null): string {
  const start = time(dayStart);
  if (!start || minutes(rule) >= 720) return rule;
  return hhmm(minutes(rule) - minutes(BASE_DAY_START) + minutes(start));
}

// quiet hours that follow your day: from the end of it to its start (when both are set)
export function dayQuiet(p: ProfileData | null | undefined): NudgeSettings["quiet"] {
  const start = time(p?.day_start);
  const end = time(p?.day_end);
  return start && end && start !== end ? { from: end, to: start } : null;
}

// the nudge settings in effect: this device's, with quiet hours from your day when it follows it
export function nudgeSettingsFor(settings: NudgeSettings, p: ProfileData | null | undefined): NudgeSettings {
  if (settings.follow_day === false) return settings;
  const q = dayQuiet(p);
  return q ? { ...settings, quiet: q } : settings;
}

export const WORK_DAYS_WORD: Record<WorkDays, string> = { "mon-fri": "Monday to Friday", "mon-sat": "Monday to Saturday", "sun-thu": "Sunday to Thursday", all: "every day" };
const WORK_DAY_SET: Record<WorkDays, number[]> = { "mon-fri": [1, 2, 3, 4, 5], "mon-sat": [1, 2, 3, 4, 5, 6], "sun-thu": [0, 1, 2, 3, 4], all: [0, 1, 2, 3, 4, 5, 6] };

// whether a moment falls in your working hours (on a working day); null when they aren't set
export function workingAt(p: ProfileData | null | undefined, weekday: number, at: string): boolean | null {
  const from = time(p?.work_start);
  const to = time(p?.work_end);
  if (!from || !to) return null;
  const days = p?.work_days ? WORK_DAY_SET[p.work_days] : WORK_DAY_SET.all;
  const m = minutes(at);
  const a = minutes(from);
  const b = minutes(to);
  // hours running past midnight (12:00 to 00:00, or 14:00 to 02:00) belong to the day they started
  if (a < b) return days.includes(weekday) && m >= a && m < b;
  if (m >= a) return days.includes(weekday);
  return m < b && days.includes((weekday + 6) % 7);
}

const PART_WORD: Record<BriefPart, string> = { today: "today", late: "what's late", renewals: "renewals", money: "money", coming: "what's coming", work: "work", learning: "practice" };

// one line for lists and cards: "Short answers · day 12 pm – 1 am · works noon – midnight"
export function profileSummary(p: ProfileData | null | undefined): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.reply) parts.push(`${p.reply[0].toUpperCase()}${p.reply.slice(1)} answers`);
  const ds = time(p.day_start);
  const de = time(p.day_end);
  if (ds && de) parts.push(`day ${clockWords(ds)} – ${clockWords(de)}`);
  else if (ds) parts.push(`day starts ${clockWords(ds)}`);
  const ws = time(p.work_start);
  const we = time(p.work_end);
  if (ws && we) parts.push(`works ${clockWords(ws)} – ${clockWords(we)}${p.work_days && p.work_days !== "all" ? `, ${WORK_DAYS_WORD[p.work_days]}` : ""}`);
  if (p.city) parts.push(p.city);
  const left = BRIEF_PARTS.filter((x) => (p.brief_skip || []).includes(x));
  if (left.length) parts.push(`briefing without ${left.map((x) => PART_WORD[x]).join(", ")}`);
  return parts.join(" · ");
}

// What the assistant is told about them, line by line (nothing when nothing is set).
export function profileLines(p: ProfileData | null | undefined): string[] {
  if (!p) return [];
  const out: string[] = [];
  if (p.name) out.push(`- Call them ${p.name}.`);
  if (p.about) out.push(`- About them, in their words: ${String(p.about).replace(/\s+/g, " ").trim().slice(0, 600)}`);
  if (p.city) out.push(`- They live in ${p.city}.`);
  if (p.languages) out.push(`- Languages they use: ${p.languages}. Answer in the one they write or speak in.`);
  if (p.reply === "short") out.push("- They like short answers: a line or two, details only when asked.");
  else if (p.reply === "detailed") out.push("- They like detailed answers, with reasons and trade-offs.");
  const ds = time(p.day_start);
  const de = time(p.day_end);
  if (ds || de) out.push(`- Their day: ${ds ? `starts about ${clockWords(ds)}` : ""}${ds && de ? ", " : ""}${de ? `ends about ${clockWords(de)}` : ""}. Plan and remind within it, not at office hours by habit.`);
  const ws = time(p.work_start);
  const we = time(p.work_end);
  if (ws && we) out.push(`- They work ${clockWords(ws)} to ${clockWords(we)}, ${p.work_days ? WORK_DAYS_WORD[p.work_days] : "every day"}.`);
  return out;
}

export { PROFILE_ID };
