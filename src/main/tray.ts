// The tray icon: Redline stays here when the window is closed, so reminders still ring. A click
// opens the window; the menu has Quick capture, the common "new" actions and the switches.
import path from "path";
import { app, Menu, nativeImage, Tray } from "electron";
import type { Alert, RunningTimer } from "@shared/ipc";
import { getPrefs, setPrefs } from "./prefs";
import { applyStartAtLogin } from "./startup";
import { command, openQuick, setQuitting, showMain, toggleMain } from "./windows";
import { resource } from "./resources";
import { menuText, timerLine } from "./timers";

let tray: Tray | null = null;
let next: Alert | null = null;
let timers: RunningTimer[] = [];

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (ms: number) => {
  const d = new Date(ms);
  const t = new Date();
  const tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
  if (d.toDateString() === t.toDateString()) return "today";
  if (d.toDateString() === tomorrow.toDateString()) return "tomorrow";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
};

function image() {
  const dir = resource("tray");
  if (process.platform === "darwin") {
    const img = nativeImage.createFromPath(path.join(dir, "trayTemplate.png"));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(path.join(dir, process.platform === "win32" ? "tray.ico" : "tray.png"));
}

const accel = (s: string) => s.replace("CommandOrControl", process.platform === "darwin" ? "Cmd" : "Ctrl");

export function buildTrayMenu() {
  if (!tray) return;
  const p = getPrefs();
  const menu = Menu.buildFromTemplate([
    { label: "Open Redline", click: showMain },
    { label: p.quickShortcut ? `Quick capture\t${accel(p.quickShortcut)}` : "Quick capture", click: openQuick },
    { label: p.talkShortcut ? `Talk to the assistant\t${accel(p.talkShortcut)}` : "Talk to the assistant", click: () => command({ type: "talk" }) },
    { type: "separator" },
    ...timers.flatMap((t): Electron.MenuItemConstructorOptions[] => [
      { label: menuText(timerLine(t)), click: () => command({ type: "navigate", to: `/work/${t.id}` }) },
      { label: timers.length > 1 ? menuText(`Stop ${t.name} and log the time`) : "Stop and log the time", click: () => command({ type: "timer-stop", id: t.id }) },
      { type: "separator" },
    ]),
    { label: next ? menuText(`Next: ${next.title} · ${day(next.at)} ${time(next.at)}`) : "Nothing coming up", enabled: !!next, click: () => next && command({ type: "navigate", to: next.url }) },
    { type: "separator" },
    { label: "New to-do", click: () => command({ type: "new", what: "todo" }) },
    { label: "New note", click: () => command({ type: "new", what: "note" }) },
    { label: "Add an expense", click: () => command({ type: "new", what: "money" }) },
    { label: "Ask the assistant", click: () => command({ type: "navigate", to: "/assistant" }) },
    { type: "separator" },
    { label: "Sync now", click: () => command({ type: "sync" }, { show: false }) },
    {
      label: "Notifications",
      type: "checkbox",
      checked: p.notifications,
      click: (i) => {
        setPrefs({ notifications: i.checked });
        buildTrayMenu();
      },
    },
    {
      label: "Start with the computer",
      type: "checkbox",
      checked: p.startAtLogin,
      click: (i) => {
        const now = setPrefs({ startAtLogin: i.checked });
        applyStartAtLogin(now.startAtLogin, now.startHidden);
        buildTrayMenu();
      },
    },
    { type: "separator" },
    {
      label: "Quit Redline",
      click: () => {
        setQuitting();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  // the e2e scenarios read the tray's menu and click it (it can't be reached from outside)
  if (process.env.REDLINE_E2E) (globalThis as any).__redlineTray = menu;
  // Windows shows 127 characters at most
  tray.setToolTip(["Redline", timers[0] ? timerLine(timers[0]) : "", next ? `next: ${next.title}, ${day(next.at)} ${time(next.at)}` : ""].filter(Boolean).join(" · ").slice(0, 127));
}

export function createTray() {
  if (tray) return tray;
  tray = new Tray(image());
  tray.on("click", () => (process.platform === "darwin" ? undefined : toggleMain()));
  tray.on("double-click", showMain);
  buildTrayMenu();
  return tray;
}

export function setTrayNext(a: Alert | null) {
  next = a;
  buildTrayMenu();
}

export function setTrayTimers(list: RunningTimer[]) {
  if (JSON.stringify(list) === JSON.stringify(timers)) return;
  timers = list;
  buildTrayMenu();
}

export const destroyTray = () => {
  tray?.destroy();
  tray = null;
};
