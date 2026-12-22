// A card's decisions: kept on this computer until the server has them, then kept in memory until
// the chat hears back. A card never goes back to asking between the two.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProposalItem } from "@myapp/core";

const disk = { meta: {} as Record<string, string> };
vi.mock("@/lib/bridge", () => ({
  isMac: () => false,
  bridge: {
    app: { platform: "linux" },
    db: {
      load: async () => ({ records: [], meta: { ...disk.meta } }),
      put: async () => {},
      markClean: async () => {},
      setMeta: async (k: string, v: string) => void (disk.meta[k] = v),
    },
    reminders: { schedule: async () => {} },
  },
}));
vi.mock("@/lib/router", () => ({ navigate: () => {} }));
const answer = vi.fn();
vi.mock("@/lib/api", () => ({ api: (...args: unknown[]) => answer(...args) }));

const { useRecords } = await import("@/store/records");
const { useProposals, decisionsOf, flush, applyChange } = await import("@/lib/proposals");

const card = (over: Partial<ProposalItem> = {}): ProposalItem => ({ id: "call_a", changes: [], dropped: [], decided: {}, ...over });
const shown = (p: ProposalItem) => decisionsOf(7, p, useProposals.getState().pending);

describe("a card's decisions", () => {
  beforeEach(async () => {
    disk.meta = {};
    answer.mockReset();
    useProposals.setState({ loaded: false, pending: {}, sent: {} });
    useRecords.setState({ ready: false } as any);
    await useRecords.getState().load();
    useProposals.getState().load();
  });

  it("stays decided once the server has it, before the chat hears back", async () => {
    useProposals.getState().add("7:call_a", [{ index: 0, saved: true, record_id: "rec_1" }]);
    expect(shown(card())[0]).toEqual({ saved: true, recordId: "rec_1" });
    answer.mockResolvedValue({ decided: true });
    await flush(7, "call_a");
    expect(answer).toHaveBeenCalledWith("POST", "/operator/runs/7/proposals/call_a", { results: [{ index: 0, saved: true, record_id: "rec_1" }] });
    // nothing left to send, nor kept on disk to send after a restart
    expect(useProposals.getState().pending["7:call_a"]).toBeUndefined();
    expect(JSON.parse(disk.meta.proposal_decisions)).toEqual({});
    // and the card still shows it: it used to ask again until the chat's next events came
    expect(shown(card())[0]).toEqual({ saved: true, recordId: "rec_1" });
    // once the chat has it, the server's word is the one shown
    expect(shown(card({ decided: { 0: { saved: false } } }))[0]).toEqual({ saved: false });
  });

  it("keeps a decision the server didn't get, to send again", async () => {
    useProposals.getState().add("7:call_a", [{ index: 1, saved: false }]);
    answer.mockRejectedValue(Object.assign(new Error("Can't reach the server"), { code: "NETWORK" }));
    await flush(7, "call_a");
    expect(useProposals.getState().pending["7:call_a"]).toEqual([{ index: 1, saved: false }]);
    expect(shown(card())[1]).toEqual({ saved: false, recordId: undefined });
  });

  it("lets go of one decided elsewhere: the server's word comes with the chat", async () => {
    useProposals.getState().add("7:call_a", [{ index: 0, saved: true }]);
    answer.mockRejectedValue(Object.assign(new Error("Those changes were already decided."), { code: "DECIDED" }));
    await flush(7, "call_a");
    expect(useProposals.getState().pending["7:call_a"]).toBeUndefined();
    expect(shown(card())[0]).toBeUndefined();
  });
});

// A record made from a card is saved the way its form saves it: a car's cost, a recent purchase and
// a payment are in Money too, deleting one takes its Money entry with it, and Undo puts it all back.
describe("cards keep Money in step", () => {
  beforeEach(async () => {
    useRecords.setState({ ready: false } as any);
    await useRecords.getState().load();
  });
  const live = (kind: string) => (useRecords.getState().lists as any)[kind].filter((r: any) => !r.deleted);
  const today = new Date().toISOString().slice(0, 10);

  it("a fill-up from a card is an expense in Money, and Undo takes both back", () => {
    const car = useRecords.getState().create("car", { name: "Corolla", odometer: 1000 } as any);
    const r = applyChange({ op: "create", kind: "car_log", data: { car_id: car.id, type: "fuel", date: today, amount: 5000, litres: 20 } } as any);
    expect(r.ok).toBe(true);
    const log = useRecords.getState().byId[(r as any).id] as any;
    const m = useRecords.getState().byId[log.data.money_id] as any;
    expect(m.data).toMatchObject({ type: "expense", amount: 5000, category: "Fuel" });
    expect(m.data.note).toContain("Corolla");
    // changing the cost on a card changes the expense
    const u = applyChange({ op: "update", kind: "car_log", id: log.id, set: { amount: 6000 } } as any);
    expect(u.ok).toBe(true);
    expect((useRecords.getState().byId[log.data.money_id] as any).data.amount).toBe(6000);
    (u as any).undo();
    expect((useRecords.getState().byId[log.data.money_id] as any).data.amount).toBe(5000);
    (r as any).undo();
    expect(live("car_log")).toHaveLength(0);
    expect(live("money")).toHaveLength(0);
  });

  it("a recent purchase goes into Money, one from long ago doesn't; a payment is income", () => {
    const now = applyChange({ op: "create", kind: "thing", data: { name: "Phone", category: "Phone", price: 150000, bought_on: today } } as any);
    const old = applyChange({ op: "create", kind: "thing", data: { name: "TV", category: "Electronics", price: 80000, bought_on: "2022-03-01" } } as any);
    const phone = useRecords.getState().byId[(now as any).id] as any;
    expect((useRecords.getState().byId[phone.data.money_id] as any).data).toMatchObject({ type: "expense", amount: 150000, category: "Gadgets" });
    expect((useRecords.getState().byId[(old as any).id] as any).data.money_id).toBeNull();
    const project = useRecords.getState().create("project", { name: "Shop site", status: "active" } as any);
    const pay = applyChange({ op: "create", kind: "work_log", data: { project_id: project.id, type: "payment", date: today, amount: 30000 } } as any);
    const log = useRecords.getState().byId[(pay as any).id] as any;
    expect((useRecords.getState().byId[log.data.money_id] as any).data).toMatchObject({ type: "income", amount: 30000, category: "Freelance" });
    // deleting it on a card takes its income too; Undo brings both
    const del = applyChange({ op: "delete", kind: "work_log", id: log.id } as any);
    expect(del.ok).toBe(true);
    expect(useRecords.getState().byId[log.data.money_id].deleted).toBeTruthy();
    (del as any).undo();
    expect(useRecords.getState().byId[log.id].deleted).toBeFalsy();
    expect(useRecords.getState().byId[log.data.money_id].deleted).toBeFalsy();
  });

  it("getting a wish from a card files it in Money and My things", () => {
    const wish = useRecords.getState().create("wish", { name: "Headphones", price: 9000, priority: "normal" } as any);
    const r = applyChange({ op: "update", kind: "wish", id: wish.id, set: { got: true } } as any);
    expect(r.ok).toBe(true);
    const w = useRecords.getState().byId[wish.id] as any;
    expect(w.data.got).toBe(true);
    expect((useRecords.getState().byId[w.data.money_id] as any).data.amount).toBe(9000);
    expect((useRecords.getState().byId[w.data.thing_id] as any).data.name).toBe("Headphones");
    (r as any).undo();
    expect((useRecords.getState().byId[wish.id] as any).data.got).toBeFalsy();
    expect(live("thing")).toHaveLength(0);
  });

  it("About you from a card is the one profile record: a second card adds to it, and Undo puts it back", async () => {
    const { nudgeSettingsNow } = await import("@/lib/profile");
    const { useSettings } = await import("@/store/settings");
    const { PROFILE_ID } = await import("@myapp/core");
    const first = applyChange({ op: "create", kind: "profile", data: { name: "Sam", day_start: "12:00", day_end: "01:00" } } as any);
    expect(first).toMatchObject({ ok: true, id: PROFILE_ID });
    expect(live("profile")).toHaveLength(1);
    // quiet hours follow the day: from its end to its start
    expect(nudgeSettingsNow().quiet).toEqual({ from: "01:00", to: "12:00" });
    // the assistant offered it again (it didn't see the first): it fills in the same record
    const second = applyChange({ op: "create", kind: "profile", data: { reply: "short", work_days: "mon-fri" } } as any);
    expect(second.ok).toBe(true);
    expect(live("profile")).toHaveLength(1);
    expect((useRecords.getState().byId[PROFILE_ID] as any).data).toMatchObject({ name: "Sam", reply: "short", work_days: "mon-fri", day_start: "12:00" });
    (second as any).undo();
    expect((useRecords.getState().byId[PROFILE_ID] as any).data.reply).toBeUndefined();
    (first as any).undo();
    expect(live("profile")).toHaveLength(0);
    // with no day, this computer's own quiet hours stand
    expect(nudgeSettingsNow().quiet).toEqual(useSettings.getState().nudges.quiet);
  });
});
