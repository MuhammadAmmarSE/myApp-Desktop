// Whether the computer is on battery, or its screen is locked. The screens keep their looks still
// then (lib/activity.ts): a laptop unplugged shouldn't spend its battery on a drifting background.
import { ipcMain, powerMonitor } from "electron";
import { CH, type PowerState } from "@shared/ipc";
import { broadcast } from "./windows";

let locked = false;

const battery = () => {
  try {
    return powerMonitor.isOnBatteryPower();
  } catch {
    return false;
  }
};
export const powerState = (): PowerState => ({ battery: battery(), locked });

let last = "";
function tell() {
  const s = powerState();
  const key = `${s.battery}|${s.locked}`;
  if (key === last) return;
  last = key;
  broadcast(CH.evPower, s);
}

let started = false;
export function startPower() {
  if (started) return;
  started = true;
  ipcMain.handle(CH.power, () => powerState());
  last = `${battery()}|${locked}`;
  powerMonitor.on("on-battery", tell);
  powerMonitor.on("on-ac", tell);
  powerMonitor.on("lock-screen", () => {
    locked = true;
    tell();
  });
  powerMonitor.on("unlock-screen", () => {
    locked = false;
    tell();
  });
}
