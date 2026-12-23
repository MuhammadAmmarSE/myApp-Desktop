// Where things about people, bills and practice lead: Today's rows, nudges and notifications open
// the person, the project or the page they're about; bills and money you lent ring until they're
// dealt with; and a bill that ended stops being one. (What's shown and when is core's, tested there.)
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Rec } from "@myapp/core";

vi.mock("@/lib/bridge", () => ({
  isMac: () => false,
  bridge: { app: { platform: "linux" }, db: { put: async () => {}, markClean: async () => {}, setMeta: async () => {} }, reminders: { schedule: async () => {} } },
}));
vi.mock("@/lib/router", () => ({ navigate: () => {}, useQuery: () => new URLSearchParams(), setQuery: () => {} }));
vi.mock("@/store/sync", () => ({ storeSettled: () => true, onSyncDone: () => () => {} }));

const { useRecords, EMPTY_LISTS } = await import("@/store/records");
const { useSettings } = await import("@/store/settings");
const { upcomingAlerts, ALERT_KINDS } = await import("@/lib/alerts");
const { openTarget } = await import("@/lib/nudges");
const { attentionHref } = await import("@/lib/attention");
const { endBill } = await import("@/components/money/Bills");

const NOW = new Date(2026, 11, 21, 10).getTime(); // Monday 21 December 2026, 10:00 here
const st = () => useRecords.getState();
const nudge = (id: string, category = "money") => ({ data: { text: "x", at: NOW, category, status: "pending", source: "app", related_ids: [id] } }) as unknown as Rec<"nudge">;
const rings = (word: string) => upcomingAlerts(NOW).filter((a) => a.title.includes(word));

beforeEach(() => {
  useRecords.setState({ byId: {}, lists: EMPTY_LISTS() });
  useSettings.setState({ currency: "PKR" });
});

describe("where it opens", () => {
  it("Today: a date with someone opens them, one of its own the dates", () => {
    expect(attentionHref({ to: "person", id: "per_1" })).toBe("/people?id=per_1");
    expect(attentionHref({ to: "dates" })).toBe("/people");
    expect(attentionHref({ to: "project", id: "prj_1" })).toBe("/work/prj_1");
  });
  it("a nudge opens the person, their date, or Interests", () => {
    const p = st().create("person", { name: "Sam", relation: "friend" });
    const theirs = st().create("date", { title: "Sam's birthday", kind: "birthday", month: 1, day: 2, year: null, person_id: p.id, remind: [1] });
    const alone = st().create("date", { title: "Moved in", kind: "other", month: 1, day: 2, year: null, person_id: null, remind: [1] });
    const i = st().create("interest", { name: "Arabic", goal_min: 60 });
    expect(openTarget(nudge(p.id))).toBe(`/people?id=${p.id}`);
    expect(openTarget(nudge(theirs.id))).toBe(`/people?id=${p.id}`);
    expect(openTarget(nudge(alone.id))).toBe("/people");
    expect(openTarget(nudge(i.id, "practice"))).toBe("/interests");
    st().remove(p.id);
    expect(openTarget(nudge(theirs.id))).toBe("/people");
  });
});

describe("what rings", () => {
  it("a monthly bill rings the day before and on the day, until it's noted", () => {
    const rent = st().create("money", { type: "expense", amount: 50000, currency: "PKR", category: "Rent", note: "Rent", date: "2026-11-24", recurring: "monthly" });
    expect(rings("Rent").map((a) => [new Date(a.at).getDate(), a.title, a.url])).toEqual([
      [23, "Rent due tomorrow", "/money"],
      [24, "Rent due today", "/money"],
    ]);
    st().create("money", { ...rent.data, date: "2026-12-21" });
    // this month's is paid: the next to ring is January's
    expect(rings("Rent").map((a) => new Date(a.at).getMonth())).toEqual([0, 0]);
    // a change to Money or to money with others works the list out again
    expect(ALERT_KINDS).toEqual(expect.arrayContaining(["money", "owed"]));
  });
  it("money you lent rings before it's due back, until it's settled", () => {
    const o = st().create("owed", { type: "loan", who: "Sam", amount: 9000, currency: "PKR", date: "2026-12-01", due: "2026-12-26", moves: [], closed: false });
    expect(rings("Sam").map((a) => [a.title, a.url])).toEqual([
      ["Sam pays you back tomorrow", `/owed/${o.id}`],
      ["Sam pays you back today", `/owed/${o.id}`],
    ]);
    st().update<"owed">(o.id, { closed: true });
    expect(rings("Sam")).toEqual([]);
  });
  it("a birthday's notification opens the person", () => {
    const p = st().create("person", { name: "Sam", relation: "friend" });
    st().create("date", { title: "Sam's birthday", kind: "birthday", month: 12, day: 27, year: null, person_id: p.id, remind: [1] });
    expect(rings("Sam's birthday").map((a) => a.url)).toEqual([`/people?id=${p.id}`]);
  });
});

describe("a bill that ended", () => {
  it("comes off every month's entry, and Undo puts it back", () => {
    const gym = (date: string) => st().create("money", { type: "expense", amount: 3000, currency: "PKR", category: "Health", note: "Gym", date, recurring: "monthly" });
    gym("2026-10-05");
    const last = gym("2026-11-05");
    const other = st().create("money", { type: "expense", amount: 900, currency: "PKR", category: "Bills", note: "Internet", date: "2026-11-05", recurring: "monthly" });
    const undo = endBill(st().lists.money, last);
    const monthly = () => st().lists.money.filter((m) => m.data.recurring === "monthly").map((m) => m.data.note);
    expect(monthly()).toEqual([other.data.note]);
    undo();
    expect(monthly().sort()).toEqual(["Gym", "Gym", "Internet"]);
  });
});
