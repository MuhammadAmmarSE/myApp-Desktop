// The same thing done to several records at once, with one Undo for all of it.
import type { Kind, KindData, Rec } from "@myapp/core";
import { useRecords } from "@/store/records";

// several undos as one, the last change taken back first
export const undoAll = (undos: (() => void)[]) => () => {
  for (const u of undos.slice().reverse()) u();
};

// change each one; the undo puts back only the fields that were changed, so anything edited since
// stays
export function changeAll<K extends Kind>(list: Rec<K>[], change: Partial<KindData[K]> | ((r: Rec<K>) => Partial<KindData[K]>)): () => void {
  const undos = list.map((r) => {
    const patch = typeof change === "function" ? change(r) : change;
    const now = (useRecords.getState().byId[r.id]?.data ?? r.data) as Record<string, unknown>;
    const was = Object.fromEntries(Object.keys(patch).map((k) => [k, now[k]])) as Partial<KindData[K]>;
    useRecords.getState().update<K>(r.id, patch);
    return () => useRecords.getState().update<K>(r.id, was);
  });
  return undoAll(undos);
}

export function removeAll(list: Rec[]): () => void {
  const st = useRecords.getState();
  const before = list.map((r) => st.byId[r.id] as unknown as Rec | undefined).filter((r): r is Rec => !!r && !r.deleted);
  for (const r of before) st.remove(r.id);
  return undoAll(before.map((r) => () => useRecords.getState().restore(r)));
}
