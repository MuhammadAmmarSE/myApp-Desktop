// What Capture sends with your words, how the newer cards read, and what's there already. (What's
// picked and how repeats are found is core's, tested there.)
import { beforeEach, describe as group, expect, it, vi } from "vitest";
import type { Action } from "@myapp/core";

const sent: any[] = [];
let answer: any = {};
vi.mock("@/lib/bridge", () => ({
  isMac: () => false,
  bridge: { app: { platform: "linux" }, db: { put: async () => {}, markClean: async () => {}, setMeta: async () => {} }, api: {} },
}));
vi.mock("@/store/sync", () => ({ storeSettled: () => true, onSyncDone: () => () => {} }));
vi.mock("@/lib/api", () => ({ api: async (_m: string, _p: string, body: unknown) => (sent.push(body), answer), ApiError: class extends Error {} }));

const { useRecords, EMPTY_LISTS } = await import("@/store/records");
const { useSettings } = await import("@/store/settings");
const { sortOut, describe, ACTION_AREA, ACTION_ICON } = await import("@/lib/capture");
const { worldFor, logWork } = await import("@/lib/captureWorld");
const { ACTION_TYPES } = await import("@myapp/core");
const st = () => useRecords.getState();

beforeEach(() => {
  sent.length = 0;
  answer = { summary: "", actions: [] };
  useRecords.setState({ byId: {}, lists: EMPTY_LISTS() });
  useSettings.setState({ currency: "PKR" });
});

group("what goes with the words", () => {
  it("your clock's zone, the cards this version takes, and what the words touch", async () => {
    const p = st().create("project", { name: "Shop", status: "active", currency: "USD" });
    st().create("memory", { text: "I take my tea without sugar", type: "preference" });
    st().create("memory", { text: "I swim on Sundays", type: "routine" });
    await sortOut("2 hours on the shop", { currency: "PKR", people: [], world: worldFor("2 hours on the shop") });
    const c = sent[0].context;
    expect(c.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(c.accepts).toEqual(["person", "memory", "practice", "work"]);
    expect(c.projects).toEqual([{ id: p.id, name: "Shop", status: "active", currency: "USD" }]);
    expect(c.memories.map((m: any) => m.text)).toEqual(["I take my tea without sugar"]);
    expect(sent[0].context.records.map((r: any) => r.kind)).toContain("project");
  });
  it("without the main window's records, the words still go", async () => {
    answer = { actions: [{ type: "todo", title: "Call" }] };
    const r = await sortOut("call", { currency: "PKR", people: [] });
    expect([r.actions.length, r.already, sent[0].context.projects]).toEqual([1, [], []]);
  });
});

group("what comes back", () => {
  it("someone who's there already is said, not added; a new number is a change", async () => {
    const sana = st().create("person", { name: "Sana", relation: "wife", phone: "0300 111" });
    const ask = (phone: string) => {
      answer = { actions: [{ type: "person", name: "Sana", relation: "wife", phone }] };
      return sortOut("Sana", { currency: "PKR", people: [], world: worldFor("Sana") });
    };
    expect(await ask("0300 111")).toMatchObject({ actions: [], already: ["Sana is already in People."] });
    expect((await ask("0300 222")).actions).toEqual([{ type: "change", id: sana.id, kind: "person", set: { phone: "0300 222" }, title: "Sana" }]);
  });
  it("a payment goes into Money in the project's currency, as on its page", () => {
    const p = st().create("project", { name: "Shop", status: "active", currency: "USD" });
    const id = logWork({ project_id: p.id, type: "payment", date: "2026-12-23", amount: 500 });
    const log = st().byId[id].data as any;
    expect(st().byId[log.money_id].data).toMatchObject({ type: "income", amount: 500, currency: "USD", category: "Freelance" });
  });
});

group("the cards", () => {
  const card = (a: Action) => describe(a, "PKR", undefined, undefined, undefined, [], undefined, [{ id: "p1", name: "Shop", status: "active", currency: "USD" }]);
  it("say what will be saved", () => {
    expect(card({ type: "person", name: "Hina", relation: "work", phone: "0301", details: [{ label: "Shoe size", value: "38" }] })).toMatchObject({ title: "Hina", edit: "name", detail: "Work · 0301 · Shoe size: 38" });
    expect(card({ type: "memory", text: "No sugar in my tea", memory_type: "preference" })).toMatchObject({ title: "No sugar in my tea", edit: "text", detail: "Preference · the assistant will know this" });
    expect(card({ type: "practice", interest: null, name: "Pottery", minutes: 45, date: "2020-01-05" })).toMatchObject({ title: "45 min of Pottery", edit: "", detail: expect.stringContaining("a new interest") });
    expect(card({ type: "work", project: "p1", work_type: "payment", amount: 500, date: "2020-01-05" })).toMatchObject({ title: "Paid $500 for Shop", detail: expect.stringContaining("goes into Money too") });
    expect(card({ type: "work", project: "p1", work_type: "time", minutes: 90, billable: false, date: "2020-01-05" })).toMatchObject({ title: "1 h 30 min on Shop", detail: expect.stringContaining("not billable") });
  });
  it("every kind of card has an icon and a name", () => {
    for (const t of ACTION_TYPES) expect(ACTION_AREA[t] && ACTION_ICON[t]).toBeTruthy();
  });
});
