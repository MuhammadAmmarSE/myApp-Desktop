// What the main window's records say about some words, for Capture and the Quick capture window
// (which keeps no records of its own): the ones the words may be about, what else the app knows that
// helps read them (core's captureKnows), and everyone and everything already there, so nothing is
// added twice. And time or a payment on a project, saved as the Work page saves it.
import { captureKnows, captureRecords, isoDate, type Rec, type WorkLogData } from "@myapp/core";
import { useRecords } from "@/store/records";
import { saveWorkLog } from "@/lib/work";
import type { CaptureWorld } from "@/lib/capture";

// words: what they said; about: what a proposal being changed is about already
export function worldFor(words: string, about: string[] = []): CaptureWorld {
  const { byId, lists } = useRecords.getState();
  return {
    records: captureRecords(Object.values(byId), words, { include: about }),
    knows: captureKnows(words, lists as Parameters<typeof captureKnows>[1], isoDate()),
    people: lists.person as Rec<"person">[],
    memories: lists.memory as Rec<"memory">[],
  };
}

export const logWork = (data: WorkLogData) => {
  const p = data.project_id ? useRecords.getState().byId[data.project_id] : undefined;
  return saveWorkLog(null, data, data.type === "payment", p && p.kind === "project" && !p.deleted ? (p as Rec<"project">).data.name : "");
};
