// Changes the assistant proposed for your records: you save the ones you keep. A saved change goes
// through store/records.ts like any change you make (offline first), after it's cleaned again here
// against what this computer has. Then the server is told, so the card shows it and the assistant
// hears about it. What you decided is kept here until the server has it, so a change can't be
// saved twice, even after a restart or while offline. (The phone's lib/proposals.ts does the same.)
import { create } from "zustand";
import { cleanChange, daysBetween, isoDate, newRecordData, nextPotColor, updatedRecordData, type Change, type Kind, PROFILE_ID, type ProfileData, type ProposalItem, type Rec } from "@myapp/core";
import { movePot } from "@/lib/pots";
import { buyTogether } from "@/lib/purchase";
import { owedStep } from "@/lib/owed";
import { saveCarLog } from "@/lib/car";
import { saveThing } from "@/lib/things";
import { saveWorkLog } from "@/lib/work";
import { gotWish } from "@/lib/interests";
import { saveProfile } from "@/lib/profile";
import { api } from "@/lib/api";
import { onSessionReset, useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";

export type Decision = { index: number; saved: boolean; record_id?: string };
type State = {
  loaded: boolean;
  // decisions the server doesn't have yet, by "runId:callId"
  pending: Record<string, Decision[]>;
  // decisions the server has taken, kept until the chat hears back from it (only in memory: the
  // server has them, and they reach the card with the chat's next events). Without them, a card
  // went back to "Save this?" between the server taking a decision and the chat hearing of it
  sent: Record<string, Decision[]>;
  load: () => void;
  add: (key: string, results: Decision[]) => void;
  drop: (key: string, indexes: number[]) => void;
  settle: (key: string, indexes: number[]) => void;
};

const META = "proposal_decisions";
const save = (pending: Record<string, Decision[]>) => useRecords.getState().setMeta(META, JSON.stringify(pending));

export const useProposals = create<State>((set, get) => ({
  loaded: false,
  pending: {},
  sent: {},
  load: () => {
    if (get().loaded) return;
    let pending: Record<string, Decision[]> = {};
    try {
      pending = JSON.parse(useRecords.getState().meta[META] || "{}") || {};
    } catch {
      pending = {};
    }
    set({ loaded: true, pending: Object.assign(pending, get().pending) });
  },
  add: (key, results) => {
    const pending = Object.assign({}, get().pending, { [key]: (get().pending[key] || []).concat(results) });
    set({ pending });
    save(pending);
  },
  drop: (key, indexes) => {
    const left = (get().pending[key] || []).filter((d) => !indexes.includes(d.index));
    const pending = Object.assign({}, get().pending);
    if (left.length) pending[key] = left;
    else delete pending[key];
    set({ pending });
    save(pending);
  },
  settle: (key, indexes) => {
    const taken = (get().pending[key] || []).filter((d) => indexes.includes(d.index));
    const left = (get().pending[key] || []).filter((d) => !indexes.includes(d.index));
    const pending = Object.assign({}, get().pending);
    if (left.length) pending[key] = left;
    else delete pending[key];
    const sent = Object.assign({}, get().sent, { [key]: (get().sent[key] || []).concat(taken) });
    set({ pending, sent });
    save(pending);
  },
}));

// signed out: decisions about that account's chats aren't sent from the next one
onSessionReset(() => useProposals.setState({ loaded: false, pending: {}, sent: {} }));

const keyOf = (runId: number, callId: string) => `${runId}:${callId}`;

// what's decided on a card: what the server has, then what this computer hasn't sent yet
export function decisionsOf(runId: number, p: ProposalItem, pending: Record<string, Decision[]>): Record<number, { saved: boolean; recordId?: string }> {
  const out: Record<number, { saved: boolean; recordId?: string }> = Object.assign({}, p.decided);
  const key = keyOf(runId, p.id);
  for (const d of (pending[key] || []).concat(useProposals.getState().sent[key] || [])) if (!out[d.index]) out[d.index] = { saved: d.saved, recordId: d.record_id };
  return out;
}

// Kinds whose form also keeps Money in step (a car's cost, a recent purchase, a payment): a card
// saves them the way the form does, so the assistant's records match ones made by hand.
const LINKED = new Set<Kind>(["car_log", "thing", "work_log"]);

function saveLinked(kind: Kind, prev: Rec | null, data: any): string {
  const s = useRecords.getState();
  if (kind === "car_log") {
    const car = data.car_id ? (s.byId[data.car_id] as Rec<"car"> | undefined) : undefined;
    return saveCarLog(prev as Rec<"car_log"> | null, data, car && !car.deleted ? car.data.name : "");
  }
  if (kind === "thing") {
    // a purchase from long ago would land in an old month: only a recent one goes into Money (as the form)
    const recent = !data.bought_on || daysBetween(data.bought_on, isoDate()) <= 31;
    return saveThing(prev as Rec<"thing"> | null, data, prev ? !!(prev.data as any).money_id : recent);
  }
  const project = data.project_id ? (s.byId[data.project_id] as Rec<"project"> | undefined) : undefined;
  return saveWorkLog(prev as Rec<"work_log"> | null, data, prev ? !!(prev.data as any).money_id : data.type === "payment", project && !project.deleted ? project.data.name : "");
}

// what puts these records back as they are now: created ones go, changed or deleted ones return
function undoTo(ids: (string | null | undefined)[]): (more?: (string | null | undefined)[]) => () => void {
  const s = useRecords.getState();
  const before = new Map<string, Rec | null>();
  for (const id of ids) if (id && !before.has(id)) before.set(id, s.byId[id] ? { ...s.byId[id] } : null);
  return (more = []) => {
    for (const id of more) if (id && !before.has(id)) before.set(id, null);
    return () => {
      const st = useRecords.getState();
      for (const [id, was] of before) {
        const cur = st.byId[id];
        if (!was || was.deleted) {
          if (cur && !cur.deleted) st.remove(id);
        } else st.restore(was);
      }
    };
  };
}
const moneyOf = (id: string) => ((useRecords.getState().byId[id]?.data as any)?.money_id as string | null | undefined) ?? null;

// one change, saved: { ok, id, undo } or why it couldn't be. Capture and Quick capture use it too,
// for a change or a delete of something you already have
export function applyChange(change: Change): { ok: true; id: string; undo: () => void } | { ok: false; why: string } {
  const s = useRecords.getState();
  const get = (id: string) => {
    const r = s.byId[id];
    return r && !r.deleted ? { kind: r.kind, data: r.data } : null;
  };
  const today = isoDate();
  const c = cleanChange(change, { today, get });
  if ("error" in c) return { ok: false, why: c.error.replace(/\(find it first\)/, "(it may have been deleted)") };
  const ch = c.change;
  if (ch.op === "create") {
    const data = newRecordData(ch, { currency: useSettings.getState().currency, today, potColor: nextPotColor(s.lists.pot as Rec<"pot">[]) });
    if (LINKED.has(ch.kind)) {
      const id = saveLinked(ch.kind, null, data);
      const undo = undoTo([])([id, moneyOf(id)]);
      return { ok: true, id, undo };
    }
    // About you is one record for the account: a second one adds to the first
    if (ch.kind === "profile") {
      const cur = s.byId[PROFILE_ID];
      const before = cur && !cur.deleted ? { ...cur } : null;
      saveProfile(data as ProfileData);
      return { ok: true, id: PROFILE_ID, undo: before ? () => useRecords.getState().restore(before) : () => useRecords.getState().remove(PROFILE_ID) };
    }
    const rec = s.create(ch.kind, data);
    return { ok: true, id: rec.id, undo: () => useRecords.getState().remove(rec.id) };
  }
  // money moved between pots: kept on one of them
  if (ch.op === "move") {
    const undo = movePot(ch.from, ch.to, ch.amount, ch.note, ch.date);
    if (!undo) return { ok: false, why: "That pot isn't here any more." };
    return { ok: true, id: (ch.from || ch.to) as string, undo };
  }
  // several list items bought together for one price
  if (ch.op === "buy") {
    const r = buyTogether(ch.ids, { amount: ch.amount, date: ch.date, account: ch.account, fundId: ch.fund, potId: ch.pot_id, note: ch.note });
    if (!r) return { ok: false, why: "Those items aren't on your list any more, or they have a price already." };
    return { ok: true, id: r.money.id, undo: r.undo };
  }
  // a step on your money with someone: took some back, paid back, gave or lent more
  if (ch.op === "step") {
    const r = s.byId[ch.id];
    if (!r || r.deleted) return { ok: false, why: "That isn't here any more." };
    return { ok: true, id: ch.id, undo: owedStep(ch.id, ch.step, ch.amount, { date: ch.date, note: ch.note }) };
  }
  const was = s.byId[ch.id] as Rec;
  if (ch.op === "update" && LINKED.has(ch.kind)) {
    const snap = undoTo([ch.id, moneyOf(ch.id)]);
    saveLinked(ch.kind, was, updatedRecordData(ch.kind, was.data, ch.set));
    return { ok: true, id: ch.id, undo: snap([moneyOf(ch.id)]) };
  }
  // got something on the wishlist: in Money and My things too, as swiping it does
  if (ch.op === "update" && ch.kind === "wish" && ch.set.got === true && !(was.data as any).got) {
    const before = was.data;
    const { got: _got, got_on: _on, ...rest } = ch.set as Record<string, unknown>;
    if (Object.keys(rest).length) s.update(ch.id, () => updatedRecordData(ch.kind, before, rest));
    const fresh = useRecords.getState().byId[ch.id] as Rec<"wish">;
    const undoGot = gotWish(fresh, { money: !!fresh.data.price, thing: true });
    return {
      ok: true,
      id: ch.id,
      undo: () => {
        undoGot();
        useRecords.getState().update(ch.id, () => before as any);
      },
    };
  }
  if (ch.op === "update") {
    const before = was.data;
    s.update(ch.id, () => updatedRecordData(ch.kind, before, ch.set));
    return { ok: true, id: ch.id, undo: () => useRecords.getState().update(ch.id, () => before as any) };
  }
  // a car's cost, a purchase or a payment goes with its entry in Money, as deleting it on its screen does
  const linkedMoney = LINKED.has(ch.kind) ? moneyOf(ch.id) : null;
  if (linkedMoney && useRecords.getState().byId[linkedMoney] && !useRecords.getState().byId[linkedMoney].deleted) {
    const snap = undoTo([ch.id, linkedMoney]);
    s.remove(ch.id);
    s.remove(linkedMoney);
    return { ok: true, id: ch.id, undo: snap() };
  }
  s.remove(ch.id);
  return { ok: true, id: ch.id, undo: () => useRecords.getState().restore(Object.assign({}, was, { deleted: 0 as const })) };
}

// tell the server what's been decided on a card (quietly retried by the next decision or visit)
export async function flush(runId: number, callId: string) {
  const key = keyOf(runId, callId);
  const results = useProposals.getState().pending[key];
  if (!results || !results.length) return;
  try {
    await api("POST", `/operator/runs/${runId}/proposals/${encodeURIComponent(callId)}`, { results });
    useProposals.getState().settle(
      key,
      results.map((r) => r.index),
    );
  } catch (e: any) {
    if (e && (e.code === "DECIDED" || e.code === "NOT_FOUND"))
      useProposals.getState().drop(
        key,
        results.map((r) => r.index),
      );
  }
}

// save some changes of a card (indexes), skip others: { saved, failed: [{ index, why }], undo }
export function decide(runId: number, p: ProposalItem, saveIdx: number[], skipIdx: number[]) {
  const results: Decision[] = [];
  const undos: (() => void)[] = [];
  const failed: { index: number; why: string }[] = [];
  for (const i of saveIdx) {
    const change = p.changes[i];
    if (!change) continue;
    const r = applyChange(change);
    if (!r.ok) {
      failed.push({ index: i, why: r.why });
      continue;
    }
    undos.push(r.undo);
    results.push({ index: i, saved: true, record_id: change.op === "create" ? r.id : undefined });
  }
  for (const i of skipIdx) if (p.changes[i]) results.push({ index: i, saved: false });
  if (results.length) {
    useProposals.getState().add(keyOf(runId, p.id), results);
    void flush(runId, p.id);
  }
  return { saved: results.filter((r) => r.saved).length, failed, undo: () => undos.reverse().forEach((u) => u()) };
}
