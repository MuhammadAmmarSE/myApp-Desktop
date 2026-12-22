// About you on this computer: the one `profile` record (core's PROFILE_ID), read by Today, the nudge
// check and the assistant, and saved in Settings → About you or from an assistant card. Nudge
// settings in effect are this computer's, with quiet hours from your day when they follow it.
import { useMemo } from "react";
import { nudgeSettingsFor, profileOf, PROFILE_ID, type NudgeSettings, type ProfileData } from "@myapp/core";
import { useList, useRecords } from "@/store/records";
import { useSettings } from "@/store/settings";
import { useAuth } from "@/store/auth";
import { now } from "@/lib/clock";

export function useProfile(): ProfileData | null {
  const list = useList("profile");
  return useMemo(() => profileOf(list), [list]);
}

// the profile as it is now, outside a screen (the nudge check, alerts)
export function currentProfile(): ProfileData | null {
  return profileOf(useRecords.getState().lists.profile || []);
}

// one record for the whole account: made once (on any device), then changed in place
export function saveProfile(patch: Partial<ProfileData>) {
  const st = useRecords.getState();
  const cur = st.byId[PROFILE_ID];
  if (!cur) st.createOnce(PROFILE_ID, "profile", patch as ProfileData, now());
  else if (cur.deleted) st.restore({ ...cur, data: { ...(cur.data as ProfileData), ...patch } });
  else st.update<"profile">(PROFILE_ID, patch);
}

export function useNudgeSettings(): NudgeSettings {
  const settings = useSettings((s) => s.nudges);
  const profile = useProfile();
  return useMemo(() => nudgeSettingsFor(settings, profile), [settings, profile]);
}

export function nudgeSettingsNow(): NudgeSettings {
  return nudgeSettingsFor(useSettings.getState().nudges, currentProfile());
}

// what the app calls you: About you first, then this computer's setting, then the account's name
export function useDisplayName(): string {
  const profile = useProfile();
  const setting = useSettings((s) => s.name);
  const account = useAuth((s) => s.user?.name) || "";
  return (profile?.name || "").trim() || setting || account || "";
}
