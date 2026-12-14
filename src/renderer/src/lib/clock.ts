// The current time. `now()` for event handlers; `useNow()` for screens, which re-render so
// "today", "late" and "in 5 min" stay true when Redline is left open past midnight.
//
// One clock for every screen: a single timer, woken for the soonest tick anyone asked for, and each
// screen re-rendered only when its own step (a minute, a second) turns over. A minute turns over
// with the real one. While the window is hidden the clock doesn't tick at all (nothing on screen to
// keep true); shown again, it catches up at once.
import { useEffect, useState } from "react";

export const now = () => Date.now();

type Sub = { every: number; step: number; fn: (t: number) => void };
const subs = new Set<Sub>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

// which step of `every` a moment falls in (tested)
export const stepOf = (t: number, every: number) => Math.floor(t / every);
// when the next step of any of them begins; a minute's a touch after, so the clock on screen has
// moved when it changes
export function nextWake(t: number, everies: number[]): number {
  let at = Infinity;
  for (const every of everies) at = Math.min(at, (stepOf(t, every) + 1) * every + (every >= 60000 ? 50 : 0));
  return at;
}

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

function tick() {
  const t = Date.now();
  for (const s of subs) {
    const step = stepOf(t, s.every);
    if (step !== s.step) {
      s.step = step;
      s.fn(t);
    }
  }
  arm();
}

function arm() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!subs.size || hidden()) return;
  const t = Date.now();
  timer = setTimeout(tick, Math.max(10, nextWake(t, [...subs].map((s) => s.every)) - t));
}

function listen() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => (hidden() ? arm() : tick()));
}

export function onClock(every: number, fn: (t: number) => void): () => void {
  listen();
  const s: Sub = { every, step: stepOf(Date.now(), every), fn };
  subs.add(s);
  arm();
  return () => {
    subs.delete(s);
    arm();
  };
}

export function useNow(everyMs = 60000) {
  const [t, setT] = useState(now);
  useEffect(() => {
    // the step may have turned over between the first render and now
    if (stepOf(Date.now(), everyMs) !== stepOf(t, everyMs)) setT(now());
    return onClock(everyMs, setT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyMs]);
  return t;
}
