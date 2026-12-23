// Several records at once: one Undo for all of it, which puts back only what was changed. And the
// work timer: what the tray says about it, and stopping one without losing its time.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NUDGE_SETTINGS, type Rec } from "@myapp/core";
import { rec } from "./helpers";

vi.mock("@/lib/bridge", () => ({
  isMac: () => false,
  bridge: { app: { platform: "linux" }, db: { load: async () => ({ records: [], meta: {} }), put: async () => {}, markClean: async () => {}, setMeta: async () => {} } },
}));
vi.mock("@/lib/router", () => ({ navigate: () => {} }));
const said: { text: string; action?: { label: string; run: () => void } }[] = [];
vi.mock("@/components/ui/Toast", () => ({ toast: Object.assign((text: string, o: any = {}) => said.push({ text, action: o.action }), { undo: () => {}, success: () => {} }) }));

const { changeAll, removeAll, undoAll } = await import("@/lib/bulk");
const { runningTimers, stopAndLog } = await import("@/lib/work");
const { useRecords, EMPTY_LISTS } = await import("@/store/records");
const { useUI } = await import("@/store/ui");
const { useSettings } = await import("@/store/settings");
const { cleanTimers, menuText, timerLine } = await import("../../src/main/timers");
const { countBadges, nextNudgeAt } = await import("@/store/badges");

const st = () => useRecords.getState();
beforeEach(() => {
  useRecords.setState({ byId: {}, lists: EMPTY_LISTS() });
  useUI.setState({ editing: null });
  said.length = 0;
});

describe("several at once", () => {
  it("changes them all; the undo leaves what was edited since", () => {
    const a = st().create("money", { type: "expense", amount: 100, currency: "PKR", category: "Food", note: "a", date: "2026-12-01" });
    const b = st().create("money", { type: "expense", amount: 200, currency: "PKR", category: "Fuel", note: "b", date: "2026-12-02" });
    const undo = changeAll([a, b], { category: "Other" });
    expect(st().lists.money.map((m) => m.data.category)).toEqual(["Other", "Other"]);
    st().update<"money">(a.id, { amount: 150 });
    undo();
    expect(st().lists.money.map((m) => [m.data.category, m.data.amount])).toEqual([["Food", 150], ["Fuel", 200]]);
  });
  it("removes them and brings every one back, once", () => {
    const list = ["x", "y", "z"].map((t) => st().create("clip", { text: t, tags: [] }));
    st().remove(list[2].id);
    const undo = removeAll(list as Rec[]);
    expect(st().lists.clip).toHaveLength(0);
    undo();
    // the one deleted before isn't brought back with them
    expect(st().lists.clip.map((c) => c.data.text).sort()).toEqual(["x", "y"]);
  });
  it("undoes the last change first", () => {
    const order: number[] = [];
    undoAll([() => order.push(1), () => order.push(2)])();
    expect(order).toEqual([2, 1]);
  });
});

describe("the work timer", () => {
  const from = Date.now() - 85 * 60000;
  const start = () => st().create("project", { name: "Booking site", status: "active", timer_from: from });
  it("lists the ones running, the last started first", () => {
    const list = [rec("project", { name: "A", status: "active", timer_from: 1000 }), rec("project", { name: "B", status: "active", timer_from: null }), rec("project", { name: "C", status: "active", timer_from: 5000 })];
    expect(runningTimers(list as Rec<"project">[]).map((t) => t.name)).toEqual(["C", "A"]);
  });
  it("stopping opens Log time with the minutes; saved, nothing more is said", () => {
    const p = start();
    stopAndLog(p.id);
    expect(st().lists.project[0].data.timer_from).toBeNull();
    expect(useUI.getState().editing).toMatchObject({ kind: "work_log", preset: { type: "time", project_id: p.id, minutes: 85 } });
    st().create("work_log", { type: "time", project_id: p.id, minutes: 85, date: "2026-12-23" });
    useUI.getState().closeEditor();
    expect(said).toEqual([]);
  });
  it("closed without saving, the time isn't lost: the timer can run on from when it started", () => {
    const p = start();
    stopAndLog(p.id);
    useUI.getState().closeEditor();
    expect(said[0].text).toBe("1 h 25 min on Booking site not logged");
    said[0].action!.run();
    expect(st().lists.project[0].data.timer_from).toBe(from);
  });
  it("one stopped somewhere else says so and opens nothing", () => {
    const p = st().create("project", { name: "Shop", status: "active" });
    stopAndLog(p.id);
    expect(said[0].text).toBe("That timer isn't running any more");
    expect(useUI.getState().editing).toBeNull();
  });
  it("the tray takes only what is a timer, three at most, and says since when", () => {
    const now = new Date(2026, 11, 23, 14, 0).getTime();
    const at = new Date(2026, 11, 23, 10, 24).getTime();
    const list = cleanTimers([{ id: "p1", name: " Salt &  Co ", from: at, extra: 1 }, { id: "../x", name: "n", from: at }, { id: "p2", from: "soon" }, null, { id: "p3", name: "", from: at }, { id: "p4", name: "d", from: at }, { id: "p5", name: "e", from: at }], now);
    expect(list).toEqual([{ id: "p1", name: "Salt & Co", from: at }, { id: "p3", name: "a project", from: at }, { id: "p4", name: "d", from: at }]);
    expect(cleanTimers("nope")).toEqual([]);
    expect(timerLine(list[0], now)).toMatch(/^Timer on Salt & Co since 10:24/);
    expect(timerLine({ ...list[0], from: at - 86400000 }, now)).toMatch(/since .*22.*, 10:24/);
    expect(menuText("Salt & Co")).toBe("Salt && Co");
  });
});

describe("Nudges in the sidebar", () => {
  const nudge = (o: object) => st().create("nudge", { text: "Pay the fee", kind: "reminder", due_at: Date.now() - 60000, priority: "normal", status: "pending", related_ids: [], created_by: "assistant", category: "assistant", ...o } as any);
  it("counts what's waiting now, and knows when the next one comes", () => {
    // no quiet hours: the test may run at any hour
    useSettings.getState().set({ nudges: { ...DEFAULT_NUDGE_SETTINGS, quiet: null, follow_day: false } });
    expect(nextNudgeAt()).toBeNull();
    nudge({});
    nudge({ text: "done one", status: "done" });
    const soon = Date.now() + 3600000;
    nudge({ text: "later", due_at: soon });
    const b = countBadges("2026-12-23");
    expect(b.nudges).toEqual({ n: 1, tone: "muted" });
    nudge({ text: "urgent", priority: "high" });
    expect(countBadges("2026-12-23").nudges).toEqual({ n: 2, tone: "accent" });
    expect(nextNudgeAt()).toBeGreaterThanOrEqual(soon);
  });
});
