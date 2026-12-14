// Commands from the main process (the tray, the menu, notifications, Quick capture). The shell
// handles them once it's up; one that comes while the window is still loading your records waits
// for it here instead of being lost (a Quick capture save, say). Signed out, what's waiting goes.
import type { Command } from "@shared/ipc";
import { bridge } from "./bridge";

export const MAX_WAITING = 50;

// the waiting line, on its own (tested)
export function commandQueue<T>(max = MAX_WAITING) {
  let handler: ((c: T) => void) | null = null;
  let waiting: T[] = [];
  return {
    push(c: T) {
      if (handler) handler(c);
      else waiting = waiting.concat(c).slice(-max);
    },
    // the shell is up: what waited is handled now, in order; gives what stops it
    handle(fn: (c: T) => void) {
      handler = fn;
      const now = waiting;
      waiting = [];
      for (const c of now) fn(c);
      return () => {
        if (handler === fn) handler = null;
      };
    },
    drop() {
      waiting = [];
    },
    get size() {
      return waiting.length;
    },
  };
}

const queue = commandQueue<Command>();
let listening = false;
// called once the page starts (main window only)
export function listenForCommands() {
  if (listening || !bridge?.on) return;
  listening = true;
  bridge.on("command", (c) => queue.push(c));
}
export const handleCommands = (fn: (c: Command) => void) => queue.handle(fn);
export const dropWaitingCommands = () => queue.drop();
