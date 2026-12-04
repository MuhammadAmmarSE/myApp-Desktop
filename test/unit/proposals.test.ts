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
const { useProposals, decisionsOf, flush } = await import("@/lib/proposals");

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
