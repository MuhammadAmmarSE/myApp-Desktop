// Whether the window is in front of you (visible and focused), and whether it may move just for
// looks ("ambient"). <html data-active> and <html data-ambient> say them to the CSS.
//
// Active: visible and focused. Pages that follow the server (the assistant's lists) and the clock's
// ticks for looks wait while the window is hidden.
// Ambient: active, and you've used it (pointer or keys) in the last minute, and the computer isn't on
// battery or locked, and motion isn't calm. Only then do the Aurora drift and the orb turn;
// otherwise they hold still, so a window left open on the desk costs nothing. A pointer move or a
// key brings them back at once. Signs that something is working (spinners, the working dots, the
// loading sweep) keep going while the window is active and the screen isn't locked
// (<html data-locked>), so a wait you're watching never looks frozen.
import { useSyncExternalStore } from "react";
import type { PowerState } from "@shared/ipc";
import { bridge } from "./bridge";

export const IDLE_MS = 60000;

export type AmbientInputs = { visible: boolean; focused: boolean; lastInputAt: number; now: number; battery: boolean; locked: boolean; reduced: boolean };
// the rule, on its own (tested)
export const ambientFrom = (i: AmbientInputs, idleMs = IDLE_MS) => i.visible && i.focused && i.now - i.lastInputAt < idleMs && !i.battery && !i.locked && !i.reduced;

const listeners = new Set<() => void>();
let active = true;
let ambient = true;
let lastInputAt = Date.now();
let power: PowerState = { battery: false, locked: false };
let reduced = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

const visible = () => (typeof document === "undefined" ? true : document.visibilityState === "visible");
const focused = () => (typeof document === "undefined" ? true : document.hasFocus());

function update() {
  if (typeof document === "undefined") return;
  const nextActive = visible() && focused();
  const nextAmbient = ambientFrom({ visible: nextActive, focused: nextActive, lastInputAt, now: Date.now(), battery: power.battery, locked: power.locked, reduced });
  document.documentElement.dataset.locked = String(power.locked);
  if (nextActive === active && nextAmbient === ambient) return;
  active = nextActive;
  ambient = nextAmbient;
  const root = document.documentElement;
  root.dataset.active = String(active);
  root.dataset.ambient = String(ambient);
  root.dataset.locked = String(power.locked);
  listeners.forEach((fn) => fn());
}

// a minute after the last pointer move or key, ambient motion stops; one timer, moved on only when
// it fires (not on every move)
function armIdle() {
  if (idleTimer) return;
  idleTimer = setTimeout(
    () => {
      idleTimer = null;
      if (Date.now() - lastInputAt >= IDLE_MS) update();
      else armIdle();
    },
    Math.max(50, lastInputAt + IDLE_MS - Date.now()),
  );
}

const onInput = () => {
  lastInputAt = Date.now();
  if (!ambient) update();
  armIdle();
};

let started = false;
export function startActivity() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastInputAt = Date.now();
  active = visible() && focused();
  ambient = ambientFrom({ visible: active, focused: active, lastInputAt, now: lastInputAt, battery: power.battery, locked: power.locked, reduced });
  document.documentElement.dataset.active = String(active);
  document.documentElement.dataset.ambient = String(ambient);
  window.addEventListener("focus", update);
  window.addEventListener("blur", update);
  document.addEventListener("visibilitychange", update);
  const opts = { capture: true, passive: true } as const;
  for (const ev of ["pointermove", "pointerdown", "keydown", "wheel"]) window.addEventListener(ev, onInput, opts);
  armIdle();
  // on battery or locked: the main process says so
  void bridge?.power
    ?.state()
    .then((p) => {
      power = p;
      update();
    })
    .catch(() => {});
  bridge?.on?.("power", (p) => {
    power = p;
    update();
  });
}

// calm motion (Settings, or the system asking for less): App.tsx says it
export function setCalm(on: boolean) {
  if (reduced === on) return;
  reduced = on;
  update();
}

export const isActive = () => active;
export const isAmbient = () => ambient;

const subscribe = (fn: () => void) => {
  startActivity();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
// called whenever either changes
export const onActivity = (fn: () => void) => subscribe(fn);

export function useWindowActive() {
  return useSyncExternalStore(subscribe, () => active, () => true);
}
export function useAmbient() {
  return useSyncExternalStore(subscribe, () => ambient, () => true);
}

// settles when the window is visible again (at once if it is), or when cancelled (the screen
// waiting for it went away)
export function whenVisible(): { promise: Promise<void>; cancel: () => void } {
  if (visible()) return { promise: Promise.resolve(), cancel: () => {} };
  let done = () => {};
  const promise = new Promise<void>((resolve) => {
    const on = () => {
      if (visible()) done();
    };
    done = () => {
      document.removeEventListener("visibilitychange", on);
      resolve();
    };
    document.addEventListener("visibilitychange", on);
  });
  return { promise, cancel: () => done() };
}
export const isVisible = visible;
