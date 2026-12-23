// "Brief me" on the computer: core's `brief`, made from this computer's records (so it works
// offline), shown in a dialog over whatever page is open (components/shell/BriefHost) and read aloud
// when you ask by voice or press Read aloud. The parts you chose are in About you, the same on every
// device.
import { useMemo } from "react";
import { create } from "zustand";
import { brief, briefParts, isoDate, type Brief, type BriefLine, type BriefWorld } from "@myapp/core";
import { useList, useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";
import { useSync } from "@/store/sync";
import { edit } from "@/store/ui";
import { now as clockNow, useNow } from "./clock";
import { attentionHref, useAttentionWorld } from "./attention";
import { currentProfile, useDisplayName, useProfile } from "./profile";
import { navigate } from "./router";
import { hush, speak, useSpeaking } from "./speech";

// open: the dialog is up. said: what is being read from it (so closing it stops only that)
export const useBriefDialog = create<{ open: boolean; said: boolean }>(() => ({ open: false, said: false }));

// the briefing as things are right now, outside a page (to read it aloud)
export function briefNow(name = ""): Brief {
  const now = clockNow();
  return brief(useRecords.getState().lists as unknown as BriefWorld, { today: isoDate(new Date(now)), now, currency: useSettings.getState().currency, parts: briefParts(currentProfile()), online: !useSync.getState().offline, name });
}

export function readBrief(name = currentProfile()?.name || useSettings.getState().name || "") {
  useBriefDialog.setState({ said: true });
  speak(briefNow(name).spoken);
}
export function stopBrief() {
  if (useBriefDialog.getState().said && useSpeaking.getState().speaking) hush();
  useBriefDialog.setState({ said: false });
}
export function openBrief(opts: { aloud?: boolean } = {}) {
  useBriefDialog.setState({ open: true });
  if (opts.aloud) readBrief();
}
export function closeBrief() {
  stopBrief();
  useBriefDialog.setState({ open: false });
}

// a line opens what it's about: a plan, a to-do or a reminder in its editor, the rest on their page
export function openBriefLine(l: BriefLine) {
  closeBrief();
  const rec = l.ids.length === 1 ? useRecords.getState().byId[l.ids[0]] : undefined;
  if (rec && !rec.deleted && (rec.kind === "event" || rec.kind === "todo" || rec.kind === "reminder")) return edit(rec.kind, rec as never);
  navigate(attentionHref(l.open));
}

// what the dialog shows, kept in step with the records under it
export function useBrief(): Brief {
  const world = useAttentionWorld();
  const nudge = useList("nudge");
  const profile = useProfile();
  const name = useDisplayName();
  const currency = useSettings((s) => s.currency);
  const online = !useSync((s) => s.offline);
  const minute = Math.floor(useNow(60000) / 60000) * 60000;
  return useMemo(() => brief({ ...world, nudge }, { today: isoDate(new Date(minute)), now: minute, currency, parts: briefParts(profile), online, name }), [world, nudge, profile, name, currency, online, minute]);
}
