// Every record, in memory (a personal app's data fits easily) and on disk (the main process keeps
// the file). Screens read lists by kind; every change is saved locally first, then synced. The same
// rules as the phone's store: a newer copy from the server wins, an unsent newer edit here stays.
import { create } from "zustand";
import { KINDS, type Kind, type KindData, type Rec } from "@myapp/core";
import type { StoredRec } from "@shared/ipc";
import { bridge } from "@/lib/bridge";
import { newId } from "@/lib/ids";

export type Stored = Rec & { dirty: 0 | 1 };
type Lists = { [K in Kind]: Rec<K>[] };
export const EMPTY_LISTS = (): Lists => Object.fromEntries(KINDS.map((k) => [k, []])) as unknown as Lists;

type State = {
  ready: boolean;
  byId: Record<string, Stored>;
  lists: Lists;
  dirtyCount: number;
  meta: Record<string, string>;
  load: () => Promise<void>;
  create: <K extends Kind>(kind: K, data: KindData[K]) => Rec<K>;
  // a record with an id worked out the same way on every device (a nudge), made only if it isn't
  // here; stamped no later than `at`, so a change made to it elsewhere wins over this copy
  createOnce: <K extends Kind>(id: string, kind: K, data: KindData[K], at: number) => Rec<K> | null;
  update: <K extends Kind>(id: string, change: Partial<KindData[K]> | ((d: KindData[K]) => KindData[K])) => void;
  remove: (id: string) => void;
  restore: (rec: Rec) => void;
  applyRemote: (recs: Rec[]) => void;
  markClean: (list: { id: string; updated_at: number }[]) => void;
  setMeta: (key: string, value: string) => void;
  reset: () => void;
};

const rebuild = (byId: Record<string, Stored>): Lists => {
  const lists = EMPTY_LISTS();
  for (const r of Object.values(byId)) if (!r.deleted && r.kind in lists) (lists[r.kind] as Rec[]).push(r);
  return lists;
};
const countDirty = (byId: Record<string, Stored>) => Object.values(byId).reduce((n, r) => n + (r.dirty ? 1 : 0), 0);

// The lists after some records changed, worked out from the lists of those kinds only (not every
// record): a changed one keeps its place, a new one goes at the end (as it does in byId), a deleted
// one leaves. One that comes back after being deleted has an older place in byId, so its kind is
// rebuilt from byId, to keep the same order a restart would give.
function nextLists(prev: Lists, before: Record<string, Stored>, byId: Record<string, Stored>, recs: Stored[]): Lists {
  const lists = { ...prev };
  const byKind = new Map<Kind, Stored[]>();
  for (const r of recs) if (r.kind in lists) byKind.set(r.kind, (byKind.get(r.kind) || []).concat(r));
  for (const [kind, changed] of byKind) {
    if (changed.some((r) => !r.deleted && before[r.id] && before[r.id].deleted)) {
      (lists as any)[kind] = Object.values(byId).filter((r) => r.kind === kind && !r.deleted);
      continue;
    }
    const list = (lists[kind] as Rec[]).slice();
    const at = new Map(list.map((r, i) => [r.id, i]));
    const gone = new Set<string>();
    for (const r of changed) {
      const i = at.get(r.id);
      if (r.deleted) {
        if (i !== undefined) gone.add(r.id);
      } else if (i !== undefined) list[i] = r;
      else {
        at.set(r.id, list.length);
        list.push(r);
      }
    }
    (lists as any)[kind] = gone.size ? list.filter((r) => !gone.has(r.id)) : list;
  }
  return lists;
}

const changeListeners = new Set<() => void>();
export const onLocalChange = (fn: () => void) => {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
};
const changed = () => changeListeners.forEach((fn) => fn());

// Sign-out, or another account signed in: everything here belongs to the account that's gone.
// The generation tells a sync that started before it not to write anything afterwards.
let generation = 0;
export const sessionGeneration = () => generation;
const resetListeners = new Set<() => void>();
export const onSessionReset = (fn: () => void) => {
  resetListeners.add(fn);
  return () => {
    resetListeners.delete(fn);
  };
};

export const useRecords = create<State>((set, get) => {
  // a change costs what it touches: the lists of its kinds, and the count moved by what it changed
  const save = (recs: Stored[]) => {
    const st = get();
    const byId = { ...st.byId };
    let dirtyCount = st.dirtyCount;
    for (const r of recs) {
      dirtyCount += (r.dirty ? 1 : 0) - (byId[r.id]?.dirty ? 1 : 0);
      byId[r.id] = r;
    }
    set({ byId, lists: nextLists(st.lists, st.byId, byId, recs), dirtyCount });
    void bridge.db.put(recs as unknown as StoredRec[]);
  };
  return {
    ready: false,
    byId: {},
    lists: EMPTY_LISTS(),
    dirtyCount: 0,
    meta: {},
    load: async () => {
      const { records, meta } = await bridge.db.load();
      const byId: Record<string, Stored> = {};
      for (const r of records) byId[r.id] = r as unknown as Stored;
      set({ byId, lists: rebuild(byId), dirtyCount: countDirty(byId), meta, ready: true });
    },
    create: (kind, data) => {
      const now = Date.now();
      const rec = { id: newId(), kind, data, created_at: now, updated_at: now, deleted: 0, dirty: 1 } as Stored;
      save([rec]);
      changed();
      return rec as unknown as Rec<typeof kind>;
    },
    createOnce: (id, kind, data, at) => {
      if (get().byId[id]) return null;
      const stamp = Math.min(at, Date.now());
      const rec = { id, kind, data, created_at: stamp, updated_at: stamp, deleted: 0, dirty: 1 } as Stored;
      save([rec]);
      changed();
      return rec as unknown as Rec<typeof kind>;
    },
    update: (id, change) => {
      const cur = get().byId[id];
      if (!cur) return;
      const data = typeof change === "function" ? (change as any)(cur.data) : { ...cur.data, ...change };
      save([{ ...cur, data, updated_at: Math.max(Date.now(), cur.updated_at + 1), dirty: 1 }]);
      changed();
    },
    remove: (id) => {
      const cur = get().byId[id];
      if (!cur) return;
      save([{ ...cur, deleted: 1, updated_at: Math.max(Date.now(), cur.updated_at + 1), dirty: 1 }]);
      changed();
    },
    restore: (rec) => {
      const cur = get().byId[rec.id];
      save([{ ...(rec as Stored), deleted: 0, updated_at: Math.max(Date.now(), (cur?.updated_at || 0) + 1), dirty: 1 }]);
      changed();
    },
    applyRemote: (recs) => {
      const byId = get().byId;
      const take: Stored[] = [];
      for (const r of recs) {
        const cur = byId[r.id];
        if (cur && cur.dirty && cur.updated_at > r.updated_at) continue;
        if (cur && !cur.dirty && cur.updated_at === r.updated_at && cur.deleted === r.deleted) continue;
        take.push({ ...r, dirty: 0 } as Stored);
      }
      if (take.length) save(take);
    },
    // The server has these copies. "dirty" is the store's own note of what's still to send: nothing
    // draws it, so it's changed on the record itself, which stays the same object in byId and in
    // the lists. A change reaching the server then redraws nothing (only the count of changes to
    // send moves), and the lists never hold a copy that byId has replaced.
    markClean: (list) => {
      const byId = get().byId;
      const sent: { id: string; updated_at: number }[] = [];
      for (const r of list) {
        const cur = byId[r.id];
        if (cur && cur.dirty && cur.updated_at === r.updated_at) {
          cur.dirty = 0;
          sent.push(r);
        }
      }
      if (!sent.length) return;
      set({ dirtyCount: Math.max(0, get().dirtyCount - sent.length) });
      void bridge.db.markClean(sent);
    },
    setMeta: (key, value) => {
      if (get().meta[key] === value) return;
      set({ meta: { ...get().meta, [key]: value } });
      void bridge.db.setMeta(key, value);
    },
    // the same as the main process's wipe: the records and their facts go, this computer's
    // settings stay
    reset: () => {
      generation++;
      const settings = get().meta.settings;
      set({ byId: {}, lists: EMPTY_LISTS(), dirtyCount: 0, meta: settings ? { settings } : {} });
      resetListeners.forEach((fn) => fn());
    },
  };
});

export const dirtyRecords = () => Object.values(useRecords.getState().byId).filter((r) => r.dirty);
export const useList = <K extends Kind>(kind: K): Rec<K>[] => useRecords((s) => s.lists[kind]) as Rec<K>[];
