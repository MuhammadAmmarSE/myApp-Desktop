// Keeps this computer and your server in step: sends local changes, then fetches everything changed
// elsewhere (the phone) since the last time. Runs a moment after each change, when the window comes
// back to the front (if the last sync was more than 15 s ago), and every minute. After a failure it
// waits longer each time (15 s, 30 s, … up to 5 minutes) before trying again by itself; "Sync now"
// and coming back online try at once.
import { create } from "zustand";
import type { Rec } from "@myapp/core";
import { api, ApiError } from "@/lib/api";
import { useRecords, dirtyRecords, onLocalChange, onSessionReset, sessionGeneration, type Stored } from "./records";
import { useAuth } from "./auth";

type SyncState = { syncing: boolean; lastAt: number | null; error: string; offline: boolean; pulled: number };
export const useSync = create<SyncState>(() => ({ syncing: false, lastAt: null, error: "", offline: false, pulled: 0 }));

const EVERY_MS = 60000;
const FOCUS_AFTER_MS = 15000;
const BACKOFF_MS = [15000, 30000, 60000, 120000, 300000];
// a change the server can't take yet (a kind it doesn't know: it's older than this app) is tried
// again after this; one it can't take as it is (too large) only once it's changed here
const HOLD_MS = 10 * 60000;
// last_sync is written down when something moved, or this long after it was last written
const LAST_SYNC_EVERY_MS = 5 * 60000;
// "Syncing…" shows only when a sync takes a moment: a quick one (most of them, every minute)
// changes nothing on screen
const SHOW_SYNCING_AFTER_MS = 400;

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let lastTry = 0; // when the last sync began
let pulledThisSession = false; // a pull went through since Redline started (or since sign-in)
let triedThisSession = false; // a sync has finished, one way or the other
// changes the server turned down, by id: kept here (still to send), not sent again until they
// change or `until` passes; why says which, for the message
const held = new Map<string, { updated_at: number; until: number; why: "later" | "refused"; reason: string }>();

const doneListeners = new Set<(ok: boolean) => void>();
export const onSyncDone = (fn: (ok: boolean) => void) => {
  doneListeners.add(fn);
  return () => {
    doneListeners.delete(fn);
  };
};

// The store holds a whole picture of your records: a pull has gone through since Redline started,
// or it couldn't reach the server but has synced before (what's here is your records as they were
// then). Not while a sync is half way through. Checks that read all your records (nudges) wait
// for this, so they never work from an empty or half-pulled store.
export function storeSettled(): boolean {
  if (running) return false;
  if (pulledThisSession) return true;
  return triedThisSession && Number(useRecords.getState().meta.cursor || 0) > 0;
}

const sendable = (now: number) =>
  dirtyRecords().filter((r) => {
    const h = held.get(r.id);
    if (!h) return true;
    if (h.updated_at !== r.updated_at) {
      held.delete(r.id);
      return true;
    }
    return h.why === "later" && now >= h.until;
  });

function heldMessage(): string {
  let later = 0;
  const refused: string[] = [];
  for (const [id, h] of held) {
    const r = useRecords.getState().byId[id];
    if (!r || !r.dirty || r.updated_at !== h.updated_at) continue;
    if (h.why === "later") later++;
    else refused.push(h.reason);
  }
  if (refused.length) {
    const why = refused[0] === "too large" ? "it's too large" : refused[0];
    return refused.length === 1 ? `1 change couldn't be saved on your server (${why}). It's kept on this computer.` : `${refused.length} changes couldn't be saved on your server (${why}). They're kept on this computer.`;
  }
  if (later) return later === 1 ? "1 change waits for your server to be updated (myapp-backend) before it syncs." : `${later} changes wait for your server to be updated (myapp-backend) before they sync.`;
  return "";
}

export async function syncNow(): Promise<boolean> {
  if (useAuth.getState().status !== "signed-in") return false;
  if (running) {
    again = true;
    return true;
  }
  running = true;
  lastTry = Date.now();
  const gen = sessionGeneration();
  // signed out (or another account in) while this was on its way: nothing it brings back is kept
  const stale = () => gen !== sessionGeneration();
  const showing = setTimeout(() => {
    if (!stale()) useSync.setState({ syncing: true });
  }, SHOW_SYNCING_AFTER_MS);
  let pulled = 0;
  let moved = false;
  let ok = false;
  try {
    let pending: Stored[] = sendable(Date.now());
    while (pending.length) {
      const batch = pending.slice(0, 200);
      pending = pending.slice(200);
      const sent = batch.map((r) => ({ id: r.id, updated_at: r.updated_at }));
      const res = await api<{ accepted: string[]; rejected: { id: string; reason: string }[]; conflicts: Rec[] }>("POST", "/sync", {
        records: batch.map(({ dirty: _d, ...r }) => r),
      });
      if (stale()) return false;
      const at = new Map(sent.map((s) => [s.id, s.updated_at]));
      // turned down: kept here, still to send (never marked as sent, so nothing written is lost)
      for (const x of res.rejected || []) {
        if (!x || !at.has(x.id)) continue;
        const later = /^unknown kind/i.test(x.reason || "");
        held.set(x.id, { updated_at: at.get(x.id)!, until: later ? Date.now() + HOLD_MS : Infinity, why: later ? "later" : "refused", reason: String(x.reason || "refused").slice(0, 60) });
      }
      const done = new Set([...res.accepted, ...res.conflicts.map((c) => c.id)]);
      for (const id of done) held.delete(id);
      const clean = sent.filter((s) => done.has(s.id));
      if (clean.length) {
        moved = true;
        useRecords.getState().markClean(clean);
      }
      if (res.conflicts.length) useRecords.getState().applyRemote(res.conflicts);
    }
    const start = Number(useRecords.getState().meta.cursor || 0);
    let cursor = start;
    for (let page = 0; page < 200; page++) {
      const res = await api<{ records: Rec[]; cursor: number; more: boolean }>("GET", `/sync?since=${cursor}`);
      if (stale()) return false;
      if (res.records.length) {
        pulled += res.records.length;
        useRecords.getState().applyRemote(res.records);
      }
      cursor = res.cursor;
      // written as each page lands, so a sync cut short starts from there next time (and only when
      // it moved: the same cursor isn't written again)
      useRecords.getState().setMeta("cursor", String(cursor));
      if (!res.more) break;
    }
    if (cursor !== start) moved = true;
    const now = Date.now();
    const written = Number(useRecords.getState().meta.last_sync || 0);
    if (moved || now - written > LAST_SYNC_EVERY_MS) useRecords.getState().setMeta("last_sync", String(now));
    pulledThisSession = true;
    failures = 0;
    ok = true;
    useSync.setState({ lastAt: now, error: heldMessage(), offline: false, pulled });
    return true;
  } catch (e) {
    if (stale()) return false;
    const err = e as ApiError;
    failures++;
    useSync.setState({ error: err.code === "NETWORK" ? "" : err.message || "Couldn't sync.", offline: err.code === "NETWORK" });
    return false;
  } finally {
    running = false;
    clearTimeout(showing);
    if (!stale()) triedThisSession = true;
    if (useSync.getState().syncing) useSync.setState({ syncing: false });
    doneListeners.forEach((fn) => fn(ok));
    if (again) {
      again = false;
      schedule(500);
    }
    periodic();
  }
}

// after a failure, a sync by itself waits for the back-off
const backoffLeft = () => (failures ? Math.max(0, lastTry + BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1] - Date.now()) : 0);

export const schedule = (ms = 1500) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(
    () => {
      timer = null;
      void syncNow();
    },
    Math.max(ms, backoffLeft()),
  );
};

// every minute (or the back-off, after a failure)
let every: ReturnType<typeof setTimeout> | null = null;
function periodic() {
  if (!started) return;
  if (every) clearTimeout(every);
  every = setTimeout(
    () => {
      every = null;
      void syncNow();
    },
    Math.max(EVERY_MS, backoffLeft()),
  );
}

// signed out: the next account starts with nothing of this one's
onSessionReset(() => {
  held.clear();
  failures = 0;
  pulledThisSession = false;
  triedThisSession = false;
  useSync.setState({ lastAt: null, error: "", offline: false, pulled: 0 });
});

let started = false;
export function startSync() {
  if (started) return;
  started = true;
  const last = useRecords.getState().meta.last_sync;
  if (last) useSync.setState({ lastAt: Number(last) });
  onLocalChange(() => schedule());
  window.addEventListener("focus", () => {
    if (Date.now() - lastTry > FOCUS_AFTER_MS) schedule(200);
  });
  window.addEventListener("online", () => {
    failures = 0;
    schedule(200);
  });
  useAuth.subscribe((s, prev) => {
    if (s.status === "signed-in" && prev.status !== "signed-in") {
      failures = 0;
      schedule(100);
    }
  });
  schedule(300);
  periodic();
}
