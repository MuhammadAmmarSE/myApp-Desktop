// What keeps the app light: when its looks may move, commands that wait for the shell, the one
// clock, the photo cache, how often the questions are asked again, and what goes to the main process.
import { describe, expect, it, vi } from "vitest";

const schedule = vi.fn(async (_alerts: unknown) => 0);
vi.mock("@/lib/bridge", () => ({
  isMac: () => false,
  bridge: {
    app: { platform: "linux" },
    db: { load: async () => ({ records: [], meta: {} }), put: async () => {}, markClean: async () => {}, setMeta: async () => {} },
    reminders: { schedule: (a: unknown) => schedule(a) },
  },
}));
vi.mock("@/lib/router", () => ({ navigate: () => {} }));

const { ambientFrom, IDLE_MS } = await import("@/lib/activity");
const { commandQueue } = await import("@/lib/commands");
const { stepOf, nextWake } = await import("@/lib/clock");
const { lruCache } = await import("@/lib/lru");
const { approvalsRetryMs } = await import("@/store/operator");
const { useRecords } = await import("@/store/records");
const { scheduleAlerts } = await import("@/lib/alerts");

describe("the looks move only while you use the window", () => {
  const base = { visible: true, focused: true, lastInputAt: 1000, now: 1000, battery: false, locked: false, reduced: false };
  it("in front, used just now, on mains power: yes", () => {
    expect(ambientFrom(base)).toBe(true);
  });
  it("a minute without a pointer move or a key: still", () => {
    expect(ambientFrom({ ...base, now: 1000 + IDLE_MS - 1 })).toBe(true);
    expect(ambientFrom({ ...base, now: 1000 + IDLE_MS })).toBe(false);
  });
  it("hidden, behind another window, on battery, locked, or calm motion: still", () => {
    expect(ambientFrom({ ...base, visible: false })).toBe(false);
    expect(ambientFrom({ ...base, focused: false })).toBe(false);
    expect(ambientFrom({ ...base, battery: true })).toBe(false);
    expect(ambientFrom({ ...base, locked: true })).toBe(false);
    expect(ambientFrom({ ...base, reduced: true })).toBe(false);
  });
});

describe("commands that come before the shell is up", () => {
  it("wait, then are handled in order once it is; later ones go straight through", () => {
    const q = commandQueue<string>();
    q.push("a");
    q.push("b");
    const seen: string[] = [];
    const stop = q.handle((c) => seen.push(c));
    expect(seen).toEqual(["a", "b"]);
    q.push("c");
    expect(seen).toEqual(["a", "b", "c"]);
    stop();
    q.push("d");
    expect(q.size).toBe(1);
  });
  it("keep only the last few, and go when dropped (signed out)", () => {
    const q = commandQueue<number>(3);
    for (let i = 0; i < 5; i++) q.push(i);
    expect(q.size).toBe(3);
    const seen: number[] = [];
    q.handle((c) => seen.push(c));
    expect(seen).toEqual([2, 3, 4]);
    const r = commandQueue<number>();
    r.push(1);
    r.drop();
    const got: number[] = [];
    r.handle((c) => got.push(c));
    expect(got).toEqual([]);
  });
  it("a stopped handler doesn't stop the one that replaced it", () => {
    const q = commandQueue<string>();
    const first: string[] = [];
    const second: string[] = [];
    const stopFirst = q.handle((c) => first.push(c));
    q.handle((c) => second.push(c));
    stopFirst();
    q.push("x");
    expect(second).toEqual(["x"]);
    expect(first).toEqual([]);
  });
});

describe("one clock", () => {
  it("wakes for the soonest step anyone asked for; a minute just after the real one turns", () => {
    const t = 10 * 60000 + 30000; // half past a minute
    expect(nextWake(t, [60000])).toBe(11 * 60000 + 50);
    expect(nextWake(t, [60000, 1000])).toBe(t + 1000);
    expect(stepOf(t, 60000)).toBe(10);
    expect(stepOf(t + 29999, 60000)).toBe(10);
    expect(stepOf(t + 30000, 60000)).toBe(11);
  });
});

describe("the photo cache", () => {
  it("keeps the last few used, the one used longest ago goes", () => {
    const c = lruCache<string, number>(2);
    c.set("a", 1);
    c.set("b", 2);
    expect(c.get("a")).toBe(1); // a used again: b is now the oldest
    c.set("c", 3);
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
    expect(c.size).toBe(2);
  });
});

describe("asking for the questions again after a failure", () => {
  it("waits longer each time, up to two minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(approvalsRetryMs)).toEqual([8000, 16000, 32000, 64000, 120000, 120000, 120000]);
  });
});

describe("what rings, handed to the main process", () => {
  it("only when the list differs from the one sent last", async () => {
    vi.useFakeTimers();
    try {
      await useRecords.getState().load();
      scheduleAlerts(0);
      await vi.advanceTimersByTimeAsync(10);
      expect(schedule).toHaveBeenCalledTimes(1);
      // a note changed: nothing that rings did
      useRecords.getState().create("note", { title: "n", body: "", tags: [] });
      scheduleAlerts(0);
      await vi.advanceTimersByTimeAsync(10);
      expect(schedule).toHaveBeenCalledTimes(1);
      // a reminder: the list is different
      useRecords.getState().create("reminder", { text: "Call the bank", at: Date.now() + 3600000, done: false } as never);
      scheduleAlerts(0);
      await vi.advanceTimersByTimeAsync(10);
      expect(schedule).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
