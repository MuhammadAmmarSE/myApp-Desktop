// What the assistant remembers about you (`memory` records): each has a type, can be true only
// until a day, and can be pinned. Expired ones leave the conversation; pinned ones and your
// preferences always come along; the rest are chosen by what the conversation is about. A new one
// that says what an old one says is a change to the old one, not a second copy.
import { daysBetween, isoDate, isValidDate, parseDate } from "./dates";
import { dayWord } from "./format";
import { MEMORY_TYPES, type MemoryData, type MemoryType } from "./kinds";
import { nudgeText } from "./nudges";

type M = { id: string; data: MemoryData; updated_at?: number; deleted?: unknown };

export const MEMORY_TYPE_WORD: Record<MemoryType, { name: string; plural: string; hint: string }> = {
  preference: { name: "Preference", plural: "Preferences", hint: "How you like things" },
  fact: { name: "Fact", plural: "Facts", hint: "Something true about your life" },
  routine: { name: "Routine", plural: "Routines", hint: "Something you do regularly" },
  goal: { name: "Goal", plural: "Goals", hint: "Something you're working towards" },
  decision: { name: "Decision", plural: "Decisions", hint: "Something you decided" },
  temporary: { name: "For now", plural: "For now", hint: "True for a while; give it an end date" },
};

// an older memory with no type is read as a fact
export const memoryType = (d: Partial<MemoryData>): MemoryType => (d.type && (MEMORY_TYPES as readonly string[]).includes(d.type) ? d.type : "fact");

// true up to its `until` day; from the day after, it no longer applies
export const memoryExpired = (d: Partial<MemoryData>, today = isoDate()) => !!d.until && isValidDate(d.until) && d.until < today;

// always in the conversation: pinned ones and preferences (that still apply)
export const memoryAlways = (d: Partial<MemoryData>) => !!d.pinned || memoryType(d) === "preference";

// a date the memory's line can carry: "(since 12 Mar)"
export const memoryDateWord = (date: string | null | undefined, today = isoDate()) => (date && parseDate(date).getTime() ? dayWord(date, today) : "");

// "until 30 Jun", "ended 2 May"
export function memoryUntilWord(d: Partial<MemoryData>, today = isoDate()): string {
  if (!d.until || !isValidDate(d.until)) return "";
  return memoryExpired(d, today) ? `ended ${dayWord(d.until, today)}` : `until ${dayWord(d.until, today)}`;
}

const STOP = new Set(
  "the a an and or but to of in on at for with from by is are was were be been it its this that these those i me my mine you your we our they them their he she his her what when where who how why do does did can could should would will shall have has had not no yes so if then than just about into over please want need get got make let tell".split(
    " ",
  ),
);
const words = (s: string) =>
  nudgeText(s)
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));

// The memories most worth bringing into a conversation that starts with `query`: expired ones never;
// pinned ones and preferences always (newest first); then the rest sharing words with it (or its
// topic named), about a record it mentions, and newer ones first when nothing matches. At most `n`.
// matching: leave out the ones that have nothing to do with it (one line of words needs less than a
// conversation), except what's true only for now.
export function rankMemories<T extends M>(memories: T[], opts: { query?: string; related?: string[]; today?: string; matching?: boolean }, n = 12): T[] {
  const today = opts.today || isoDate();
  const live = memories.filter((m) => !m.deleted && !memoryExpired(m.data, today));
  const byNew = (a: T, b: T) => (b.updated_at || 0) - (a.updated_at || 0) || a.id.localeCompare(b.id);
  const always = live.filter((m) => memoryAlways(m.data)).sort((a, b) => Number(!!b.data.pinned) - Number(!!a.data.pinned) || byNew(a, b));
  const q = new Set(words(opts.query || ""));
  const related = new Set(opts.related || []);
  const scored = live
    .filter((m) => !memoryAlways(m.data))
    .map((m) => {
      const w = new Set(words(`${m.data.text} ${m.data.topic || ""}`));
      let s = 0;
      for (const x of q) if (w.has(x)) s += 3;
      if (m.data.topic && q.has(nudgeText(m.data.topic))) s += 2;
      if ((m.data.related_ids || []).some((id) => related.has(id))) s += 4;
      const about = s > 0 || memoryType(m.data) === "temporary";
      if (m.data.date && daysBetween(m.data.date, today) <= 30 && daysBetween(m.data.date, today) >= 0) s += 0.5;
      // something true only for now matters while it lasts
      if (memoryType(m.data) === "temporary") s += 1;
      return { m, s, about };
    })
    .filter((x) => x.about || !opts.matching);
  scored.sort((a, b) => b.s - a.s || byNew(a.m, b.m));
  return always
    .concat(scored.map((x) => x.m))
    .slice(0, n);
}

// How alike two memories' words are: shared words over all their words (0 to 1). Different numbers
// make them different memories ("number 3" isn't "number 4"); a changed number is for the assistant
// to propose as a change, not for this to guess.
const keyWords = (s: string) =>
  nudgeText(s)
    .split(" ")
    .filter((w) => /\d/.test(w) || (w.length > 2 && !STOP.has(w)));
function likeness(a: string, b: string): number {
  const x = new Set(keyWords(a));
  const y = new Set(keyWords(b));
  const nums = (set: Set<string>) => [...set].filter((w) => /\d/.test(w)).sort().join(" ");
  if (nums(x) !== nums(y)) return 0;
  if (!x.size || !y.size) return nudgeText(a) === nudgeText(b) && !!nudgeText(a) ? 1 : 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

// The memory a new one repeats: `same` when it says exactly that already, `like` when it says
// nearly that (most of its words) and should be a change to the old one instead. Null when it's new.
export function memoryDuplicate<T extends M>(text: string, memories: T[], exceptId?: string): { memory: T; same: boolean } | null {
  const t = nudgeText(text);
  if (!t) return null;
  let best: { memory: T; score: number } | null = null;
  for (const m of memories) {
    if (m.deleted || m.id === exceptId) continue;
    if (nudgeText(m.data.text) === t) return { memory: m, same: true };
    const s = likeness(text, m.data.text);
    if (s >= 0.6 && (!best || s > best.score)) best = { memory: m, score: s };
  }
  return best ? { memory: best.memory, same: false } : null;
}

// A near repeat saved as a change to the memory it repeats: the new words, and whatever else the new
// one set (a kind other than the forms' own "fact", an end date, a pin, a topic, a date); the rest
// stays as it was.
export function memoryMerged(was: MemoryData, next: Partial<MemoryData>): MemoryData {
  const related = [...new Set([...(was.related_ids || []), ...(next.related_ids || [])])];
  return {
    ...was,
    text: (next.text || "").trim() || was.text,
    type: next.type && next.type !== "fact" ? next.type : was.type || next.type || null,
    until: next.until || was.until || null,
    pinned: !!next.pinned || !!was.pinned,
    topic: next.topic || was.topic,
    date: next.date || was.date || null,
    related_ids: related.length ? related : undefined,
  };
}

// the memories in the order the screens list them: pinned first, then by type, newest first;
// expired ones last
export function memoryGroups<T extends M>(memories: T[], today = isoDate()): { key: "pinned" | MemoryType | "ended"; title: string; items: T[] }[] {
  const byNew = (a: T, b: T) => (b.updated_at || 0) - (a.updated_at || 0) || a.id.localeCompare(b.id);
  const live = memories.filter((m) => !m.deleted);
  const ended = live.filter((m) => memoryExpired(m.data, today)).sort(byNew);
  const current = live.filter((m) => !memoryExpired(m.data, today));
  const out: { key: "pinned" | MemoryType | "ended"; title: string; items: T[] }[] = [];
  const pinned = current.filter((m) => m.data.pinned).sort(byNew);
  if (pinned.length) out.push({ key: "pinned", title: "Pinned", items: pinned });
  for (const t of MEMORY_TYPES) {
    const items = current.filter((m) => !m.data.pinned && memoryType(m.data) === t).sort(byNew);
    if (items.length) out.push({ key: t, title: MEMORY_TYPE_WORD[t].plural, items });
  }
  if (ended.length) out.push({ key: "ended", title: "No longer applies", items: ended });
  return out;
}
