// Nudges on the computer, the same as on the phone: the app's own check (core's planNudges) runs when
// Redline starts, when the window comes back to the front, every ten minutes, and a moment after
// records change (here or from another device). What it decides is saved through the store like any
// change: new nudges with createOnce (the same id on every device, so they never double up) and the
// ones whose reason has gone marked done. The rest is what a nudge's buttons do, and where Open goes.
//
// The check reads every record, and ends nudges whose reason it can't find: from an empty or
// half-pulled store (just signed in, or mid-sync) it would end the phone's nudges for nothing. So it
// waits until the store is settled (store/sync.ts storeSettled: a pull went through, or this
// computer has synced before and is offline) and isn't mid-sync; a check asked for meanwhile runs
// when the sync ends.
import { useMemo } from "react";
import { dueNudges, isoDate, laterNudges, nudgeAfter, nudgeDuplicate, pastNudges, planNudges, snoozeTimes, type NudgeData, type Rec } from "@myapp/core";
import { useRecords } from "@/store/records";
import { onSyncDone, storeSettled } from "@/store/sync";
import { useSettings } from "@/store/settings";
import { currentProfile, nudgeSettingsNow, useNudgeSettings } from "./profile";
import { useNow } from "@/lib/clock";
import { navigate } from "@/lib/router";

type Nudge = Rec<"nudge">;

let timer: ReturnType<typeof setTimeout> | null = null;
let lastRun = 0;

// one check now: make what's due, end what's done; returns how many it made
let deferred = false;
export function runNudgeCheck(now = Date.now()): number {
  const st = useRecords.getState();
  if (!st.ready) return 0;
  if (!storeSettled()) {
    deferred = true;
    return 0;
  }
  deferred = false;
  const s = useSettings.getState();
  const all = Object.values(st.byId) as unknown as Rec[];
  const plan = planNudges(
    {
      records: all.filter((r) => !r.deleted && r.kind !== "nudge"),
      nudges: all.filter((r) => r.kind === "nudge") as unknown as Nudge[],
      get: (id) => st.byId[id] as unknown as Rec | undefined,
      currency: s.currency,
      dayStart: currentProfile()?.day_start,
    },
    now,
    nudgeSettingsNow(),
  );
  for (const r of plan.resolve) useRecords.getState().update<"nudge">(r.id, () => r.data);
  let made = 0;
  for (const c of plan.create) if (useRecords.getState().createOnce(c.id, "nudge", c.data, c.at)) made++;
  lastRun = now;
  return made;
}

const soon = (ms: number) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    try {
      runNudgeCheck();
    } catch {
      // a check that fails is tried again on the next change; it never stops the app
    }
  }, ms);
};

// what a note, a saved clip, a memory or a word is never part of: core's nudgeCandidates reads to-dos,
// list items, money, events, dates, people, hisaabs and money with others, and recordSettled the
// record a nudge is about (none of these four kinds)
const NOT_READ = new Set(["note", "clip", "memory", "word"]);
const watched = () => {
  const lists = useRecords.getState().lists as unknown as Record<string, unknown[]>;
  return Object.keys(lists)
    .filter((k) => !NOT_READ.has(k))
    .sort()
    .map((k) => lists[k]);
};

let started = false;
export function startNudges() {
  if (started) return;
  started = true;
  soon(1500);
  onSyncDone(() => {
    if (deferred) soon(300);
  });
  // a moment after the lists the check reads change, here or from another device: typing a note
  // (saved as you type) doesn't run it again
  let last = watched();
  useRecords.subscribe(() => {
    const now = watched();
    if (now.some((l, i) => l !== last[i])) {
      last = now;
      soon(2500);
    }
  });
  let lastNudges = useSettings.getState().nudges;
  useSettings.subscribe((st) => {
    if (st.nudges !== lastNudges) {
      lastNudges = st.nudges;
      soon(500);
    }
  });
  window.addEventListener("focus", () => {
    if (Date.now() - lastRun > 60000) soon(800);
  });
  setInterval(() => soon(0), 10 * 60000);
}

// ---------- what the buttons do ----------

const put = (rec: Nudge, data: NudgeData) => {
  const was = rec.data;
  useRecords.getState().update<"nudge">(rec.id, () => data);
  return () => useRecords.getState().update<"nudge">(rec.id, () => was);
};

export const nudgeDone = (rec: Nudge) => put(rec, nudgeAfter(rec.data, "done", Date.now()));
export const nudgeDismiss = (rec: Nudge) => put(rec, nudgeAfter(rec.data, "dismiss", Date.now()));
export function nudgeSnooze(rec: Nudge, until: "hour" | "tomorrow") {
  const t = snoozeTimes(Date.now(), nudgeSettingsNow());
  return put(rec, nudgeAfter(rec.data, { snooze: until === "hour" ? t.hour : t.tomorrow }, Date.now()));
}
// shown on screen: it has been seen (once)
export function nudgeSeen(rec: Nudge) {
  if (rec.data.status === "pending") useRecords.getState().update<"nudge">(rec.id, (d) => nudgeAfter(d, "seen", Date.now()));
}
// the history (done, dismissed, no longer needed) goes; gives what brings it back
export function clearNudgeHistory(): () => void {
  const st = useRecords.getState();
  const gone = pastNudges(st.lists.nudge);
  for (const n of gone) st.remove(n.id);
  return () => {
    for (const n of gone) useRecords.getState().restore(n);
  };
}

// a nudge the assistant proposed: why it shouldn't be saved (it repeats one), or ""
export const nudgeRepeats = (data: { text: string; related_ids?: string[] }) => nudgeDuplicate(data, useRecords.getState().lists.nudge, Date.now());

// ---------- open the record it's about ----------

export function relatedOf(rec: Nudge): Rec | null {
  const byId = useRecords.getState().byId;
  for (const id of rec.data.related_ids || []) {
    const r = byId[id] as unknown as Rec | undefined;
    if (r && !r.deleted) return r;
  }
  return null;
}

// someone's day opens them, with everything about them; one of its own, the dates
export function dateHref(r: Rec<"date">): string {
  const p = r.data.person_id ? useRecords.getState().byId[r.data.person_id] : undefined;
  return p && !p.deleted ? `/people?id=${p.id}` : "/people";
}

const ROUTE: Partial<Record<string, (r: Rec) => string>> = {
  todo: () => "/todos",
  item: () => "/lists",
  event: () => "/calendar",
  date: (r) => dateHref(r as Rec<"date">),
  reminder: () => "/todos",
  person: (r) => `/people?id=${r.id}`,
  money: () => "/money",
  fund: (r) => `/funds/${r.id}`,
  owed: (r) => `/owed/${r.id}`,
  pot: (r) => `/pots/${r.id}`,
  note: (r) => `/notes/${r.id}`,
  car: () => "/car",
  car_log: () => "/car",
  thing: () => "/things",
  project: (r) => `/work/${r.id}`,
  client: () => "/work",
  server: () => "/work?tab=servers",
  domain: () => "/work?tab=domains",
  interest: () => "/interests",
  memory: () => "/memory",
};

// where Open goes: the record's own page (or its list), Money for a money nudge
export function openTarget(rec: Nudge): string | null {
  const r = relatedOf(rec);
  if (r) return (ROUTE[r.kind] || (() => null))(r) || null;
  if (rec.data.category === "money") return "/money";
  return null;
}
export function openNudge(rec: Nudge) {
  const to = openTarget(rec);
  if (to) navigate(to);
}

// ---------- for screens ----------

export function useNudges() {
  const all = useRecords((s) => s.lists.nudge);
  const settings = useNudgeSettings();
  const now = useNow(60000);
  return useMemo(() => ({ due: dueNudges(all, now, settings), later: laterNudges(all, now, settings), past: pastNudges(all), today: isoDate(new Date(now)), now, settings }), [all, now, settings]);
}
