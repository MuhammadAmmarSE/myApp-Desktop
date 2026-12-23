// What Capture knows about you when it reads your words, and what it does with something it already
// knew. One line of words goes with a little of what the app holds: how you like things and your
// day (About you), the memories these words touch, your projects and interests. The app picks them
// here, from its own records (they may be newer than the server's copy), and sends no more than
// that.
import { findPerson, type Action, type PersonRef } from "./actions";
import { peopleIn } from "./about";
import type { InterestData, MemoryData, MemoryType, PersonData, ProfileData, ProjectStatus, Rec } from "./kinds";
import { memoryDuplicate, memoryExpired, memoryMerged, memoryType, MEMORY_TYPE_WORD, rankMemories } from "./memory";
import { dayWord, money } from "./format";
import { nudgeText } from "./nudges";
import { profileOf } from "./profile";
import { minutesInWords } from "./work";

const live = <T extends { deleted?: unknown }>(list: T[] | undefined): T[] => (list || []).filter((r) => !r.deleted);

// the parts of About you that help read a line of words (not what's left out of the briefing)
const ABOUT = ["name", "about", "city", "languages", "day_start", "day_end", "work_start", "work_end", "work_days"] as const;

export interface CaptureKnows {
  profile: Partial<ProfileData> | null;
  memories: { text: string; type: MemoryType; topic?: string; until?: string; about?: string }[];
  projects: { id: string; name: string; status: ProjectStatus | string; client?: string; currency?: string }[];
  interests: { id: string; name: string }[];
}

export interface KnowsWorld {
  person?: Rec<"person">[];
  memory?: Rec<"memory">[];
  project?: Rec<"project">[];
  client?: Rec<"client">[];
  interest?: Rec<"interest">[];
  profile?: Rec<"profile">[];
}

const MAX_MEMORIES = 12;
const MAX_NAMED = 20;

export function captureKnows(text: string, world: KnowsWorld, today: string): CaptureKnows {
  const p = profileOf(world.profile || []);
  const profile: Record<string, unknown> = {};
  if (p) for (const k of ABOUT) if (p[k]) profile[k] = p[k];
  const people = live(world.person);
  const nameOf = new Map(people.map((x) => [x.id, x.data.name]));
  const clientOf = new Map(live(world.client).map((c) => [c.id, c.data.name]));
  const said = nudgeText(text);
  const names = (n: string) => !!nudgeText(n) && ` ${said} `.includes(` ${nudgeText(n)} `);
  // the ones the words name first, then the pinned, then the newest; finished ones only when named
  const projects = live(world.project)
    .filter((x) => x.data.status !== "done" || names(x.data.name))
    .sort((a, b) => Number(names(b.data.name)) - Number(names(a.data.name)) || Number(!!b.data.pinned) - Number(!!a.data.pinned) || Number(b.data.status === "active") - Number(a.data.status === "active") || b.updated_at - a.updated_at);
  for (const x of projects) nameOf.set(x.id, x.data.name);
  const related = [...peopleIn(text, people).map((x) => x.id), ...projects.filter((x) => names(x.data.name)).map((x) => x.id)];
  return {
    profile: Object.keys(profile).length ? (profile as Partial<ProfileData>) : null,
    memories: rankMemories(live(world.memory), { query: text, related, today, matching: true }, MAX_MEMORIES).map((m) => {
      const about = (m.data.related_ids || []).map((id) => nameOf.get(id)).filter(Boolean).join(", ");
      return Object.assign({ text: m.data.text.slice(0, 300), type: memoryType(m.data) }, m.data.topic ? { topic: m.data.topic } : {}, m.data.until ? { until: m.data.until } : {}, about ? { about } : {});
    }),
    projects: projects.slice(0, MAX_NAMED).map((x) => {
      const client = x.data.client_id ? clientOf.get(x.data.client_id) : "";
      return Object.assign({ id: x.id, name: x.data.name, status: x.data.status }, client ? { client } : {}, x.data.currency ? { currency: x.data.currency } : {});
    }),
    interests: live(world.interest)
      .filter((x) => !(x.data as InterestData).archived || names(x.data.name))
      .sort((a, b) => b.updated_at - a.updated_at)
      .slice(0, MAX_NAMED)
      .map((x) => ({ id: x.id, name: x.data.name })),
  };
}

// Someone or something Capture would add that's already there. A person with the same name is that
// person: what's new about them is a change to them. A memory that says nearly what one says
// changes that one (one that no longer applies starts applying again). Nothing new at all isn't a
// card, but it's said (already), so words never vanish. The app does this with all its records,
// after cleanActions, before the cards are shown.
export function settleCapture(actions: Action[], world: { people: Rec<"person">[]; memories: Rec<"memory">[]; today: string }): { actions: Action[]; already: string[] } {
  const people = live(world.people).filter((p) => p.data.relation !== "me");
  const refs: PersonRef[] = people.map((p) => ({ id: p.id, name: p.data.name, relation: p.data.relation }));
  const memories: { id: string; data: MemoryData }[] = live(world.memories).map((m) => ({ id: m.id, data: m.data }));
  const taken = new Set(actions.filter((a): a is Extract<Action, { type: "change" | "remove" }> => a.type === "change" || a.type === "remove").map((a) => a.id));
  const newPeople = new Set<string>();
  const already: string[] = [];
  const out: Action[] = [];
  for (const a of actions) {
    if (a.type === "person") {
      const key = nudgeText(a.name);
      if (newPeople.has(key)) continue;
      const same = people.filter((p) => nudgeText(p.data.name) === key);
      if (same.length !== 1) {
        newPeople.add(key);
        out.push(a);
        continue;
      }
      const set = whatsNew(same[0].data, a);
      if (!Object.keys(set).length) already.push(`${same[0].data.name} is already in People.`);
      else if (!taken.has(same[0].id)) {
        taken.add(same[0].id);
        out.push({ type: "change", id: same[0].id, kind: "person", set, title: same[0].data.name });
      }
      continue;
    }
    if (a.type === "memory") {
      const who = findPerson(refs, a.person);
      const next: Partial<MemoryData> = { text: a.text, type: a.memory_type, topic: a.topic, until: a.until ?? null, related_ids: who ? [who.id] : undefined };
      const dup = memoryDuplicate(a.text, memories);
      if (!dup) {
        memories.push({ id: `new:${memories.length}`, data: next as MemoryData });
        out.push(a);
        continue;
      }
      // said twice in one go
      if (dup.memory.id.startsWith("new:")) continue;
      const was = dup.memory.data;
      const merged = memoryMerged(was, next);
      const set: Record<string, unknown> = {};
      if (nudgeText(merged.text) !== nudgeText(was.text)) set.text = merged.text;
      if (memoryType(merged) !== memoryType(was)) set.type = merged.type;
      if ((merged.topic || "") !== (was.topic || "")) set.topic = merged.topic;
      if ((merged.related_ids || []).length !== (was.related_ids || []).length) set.related_ids = merged.related_ids;
      if (memoryExpired(was, world.today) || (a.until && a.until !== was.until)) set.until = a.until ?? null;
      if (!Object.keys(set).length) already.push(`You have this already: “${was.text}”.`);
      else if (!taken.has(dup.memory.id)) {
        taken.add(dup.memory.id);
        out.push({ type: "change", id: dup.memory.id, kind: "memory", set, title: was.text });
      }
      continue;
    }
    out.push(a);
  }
  return { actions: out, already };
}

// what a new card says about someone that isn't on them yet
function whatsNew(was: PersonData, a: Extract<Action, { type: "person" }>): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  const digits = (s?: string) => (s || "").replace(/\D/g, "");
  if (a.phone && digits(a.phone) !== digits(was.phone)) set.phone = a.phone;
  if (a.relation !== "other" && was.relation === "other") set.relation = a.relation;
  if (a.notes && !nudgeText(was.notes || "").includes(nudgeText(a.notes))) set.notes = [was.notes, a.notes].filter(Boolean).join("\n");
  const had = was.details || [];
  const said = (a.details || []).filter((d) => !had.some((h) => nudgeText(h.label) === nudgeText(d.label) && nudgeText(h.value) === nudgeText(d.value)));
  if (said.length) set.details = had.filter((h) => !said.some((d) => nudgeText(d.label) === nudgeText(h.label))).concat(said);
  return set;
}

// The words on the newer cards, for both apps: the title (edit: the field it changes, or "" when
// there's nothing to reword) and the line under it.
const RELATION_WORD: Record<string, string> = { wife: "Wife", husband: "Husband", son: "Son", daughter: "Daughter", parent: "Parent", sibling: "Brother or sister", family: "Family", friend: "Friend", work: "Work", other: "" };
export type NewerAction = Extract<Action, { type: "person" | "memory" | "practice" | "work" }>;
export function newerCard(a: NewerAction, ctx: { currency: string; projectOf: (id: string) => { name: string; currency?: string } | undefined; today?: string }): { title: string; edit: string; detail: string } {
  const day = (d: string) => dayWord(d, ctx.today);
  const join = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");
  switch (a.type) {
    case "person":
      return { title: a.name, edit: "name", detail: join([RELATION_WORD[a.relation], a.phone, ...(a.details || []).map((d) => `${d.label}: ${d.value}`), a.notes]) || "Someone new" };
    case "memory":
      return { title: a.text, edit: "text", detail: join([MEMORY_TYPE_WORD[a.memory_type].name, a.person ? `about ${a.person}` : "", a.until ? `until ${day(a.until)}` : "", "the assistant will know this"]) };
    case "practice":
      return { title: `${minutesInWords(a.minutes)} of ${a.name}`, edit: "", detail: join([day(a.date), a.note, a.interest ? "" : "a new interest"]) };
    case "work": {
      const p = ctx.projectOf(a.project);
      const on = p ? p.name : "a project";
      return a.work_type === "payment"
        ? { title: `Paid ${money(a.amount || 0, (p && p.currency) || ctx.currency)} for ${on}`, edit: "", detail: join([day(a.date), a.note, "goes into Money too"]) }
        : { title: `${minutesInWords(a.minutes || 0)} on ${on}`, edit: "", detail: join([day(a.date), a.note, a.billable === false ? "not billable" : ""]) };
    }
  }
}
export const isNewer = (a: Action): a is NewerAction => a.type === "person" || a.type === "memory" || a.type === "practice" || a.type === "work";
