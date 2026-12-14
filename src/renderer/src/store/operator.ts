// The operator on your server (the AI that carries out tasks: commands, GitHub, Firebase, DNS,
// Claude Code): whether it can be used, what it's connected to, and the questions waiting for you.
import { create } from "zustand";

import { api, ApiError } from "@/lib/api";

export type Availability = "unknown" | "ready" | "off" | "not_owner" | "paused" | "missing" | "error";

export interface Connection {
  ok: boolean;
  message?: string;
  [k: string]: any;
}
export interface OperatorStatus {
  enabled: boolean;
  pending_approvals: number;
  approval_minutes: number;
  // elevenlabs: an older server doesn't say
  connections: { server: Connection; deepseek: Connection; elevenlabs?: Connection; github: Connection; godaddy: Connection; claude: Connection; firebase: Connection };
  features?: string[]; // what the server's assistant takes: "photos", "files" (an older server says nothing)
}
export interface Approval {
  id: number;
  run_id: number;
  conversation_id: number;
  from: "operator" | "claude";
  summary: string;
  detail: Record<string, any>;
  created_at: number;
}
export interface Run {
  id: number;
  kind: "operator" | "claude";
  parent_id: number | null;
  title: string;
  status: "running" | "waiting" | "done" | "failed" | "stopped" | "interrupted";
  cwd: string | null;
  claude_session_id: string | null;
  created_at: number;
  updated_at: number;
  starred?: boolean;
  archived?: boolean;
  preview?: { from: "you" | "assistant" | "claude"; text: string; photos: number; files?: string[] } | null;
}
export type ChatCounts = { all: number; starred: number; archived: number };
// a report from one of your Claude sessions, as the questions long-poll brings it
export interface ReportNotice {
  id: number;
  session: string;
  session_url: string;
  run_id: number | null;
  status: "done" | "needs_you" | "working" | "failed";
  summary: string;
  pull_request: string | null;
  at: number;
}

type State = {
  availability: Availability;
  message: string;
  status: OperatorStatus | null;
  approvals: Approval[];
  runs: Run[]; // the newest conversations (not archived), for the assistant's first screen
  favourites: Run[]; // starred conversations (up to 6), shown first
  counts: ChatCounts | null;
  // the server knows favourites, archive, delete and photos (it sends chat counts); false: an older
  // server, so the app doesn't offer them; null: not known yet
  upToDate: boolean | null;
  runsLoaded: boolean; // the list has come back at least once (an empty list then means none)
  reportNews: ReportNotice[]; // reports that came in while Redline was open, newest last (to announce)
  // bumped to ask the chat list (the assistant's page) to read the list again
  runsVersion: number;
  loadStatus: (refresh?: boolean) => Promise<void>;
  // the list of chats changed (one started, starred, deleted, or a chat's status moved): the chat
  // list on the assistant's page reads it again; elsewhere nothing is fetched (the page reads it
  // when it opens)
  loadRuns: () => Promise<void>;
  // the chat list's first page of every chat (not archived, no search) is also the assistant's
  // first screen's: what's recent, favourites first
  takeRuns: (runs: Run[], counts: ChatCounts | null) => Promise<void>;
  setEnabled: (on: boolean) => Promise<void>;
  decide: (id: number, decision: "approve" | "deny", note?: string) => Promise<void>;
  reset: () => void;
};

// what an error from /operator means for the screens
export const availabilityOf = (e: unknown): { availability: Availability; message: string } => {
  const err = e as ApiError;
  if (err?.code === "OPERATOR_OFF") return { availability: "off", message: err.message };
  if (err?.code === "NOT_OWNER") return { availability: "not_owner", message: err.message };
  if (err?.code === "PAUSED") return { availability: "paused", message: err.message };
  if (err?.code === "NOT_FOUND" && err?.status === 404) return { availability: "missing", message: "Your server doesn't have the operator yet. Update it (myapp-backend) to use the assistant." };
  return { availability: "error", message: err?.message || "Something went wrong." };
};

let favouritesRead: { key: string; runs: Run[] } = { key: "", runs: [] };

export const useOperator = create<State>((set, get) => ({
  availability: "unknown",
  message: "",
  status: null,
  approvals: [],
  runs: [],
  favourites: [],
  counts: null,
  upToDate: null,
  runsLoaded: false,
  reportNews: [],
  loadStatus: async (refresh) => {
    try {
      const s = await api<OperatorStatus>("GET", `/operator/status${refresh ? "?refresh=1" : ""}`, undefined, { timeoutMs: 45000 });
      setIfChanged({ status: s, availability: s.enabled ? "ready" : "paused", message: s.enabled ? "" : "You switched the assistant off." });
    } catch (e) {
      set(availabilityOf(e));
    }
  },
  runsVersion: 0,
  loadRuns: async () => {
    set({ runsVersion: get().runsVersion + 1 });
  },
  takeRuns: async (runs, counts) => {
    // an older server sends no counts, and ignores the filter: it would list every chat as a favourite
    let favourites = counts ? runs.filter((r) => r.starred).slice(0, 6) : [];
    // a favourite older than the newest page (or archived): read the favourites themselves, once
    // for as long as the favourites stay the same
    if (counts && counts.starred > favourites.length && favourites.length < 6) {
      const key = `${counts.starred}|${favourites.map((r) => `${r.id}:${r.updated_at}`).join(",")}`;
      if (favouritesRead.key === key) favourites = favouritesRead.runs;
      else
        try {
          favourites = (await api<{ runs: Run[] }>("GET", "/operator/runs?filter=starred&limit=6")).runs;
          favouritesRead = { key, runs: favourites };
        } catch {
          /* the ones on the page will do */
        }
    }
    setIfChanged({ runs: runs.slice(0, 12), favourites, counts, upToDate: !!counts, runsLoaded: true, availability: "ready" });
  },
  setEnabled: async (on) => {
    await api("PUT", "/operator/enabled", { on });
    await get().loadStatus();
  },
  decide: async (id, decision, note) => {
    await api("POST", `/operator/approvals/${id}`, { decision, note: note || undefined });
    set({ approvals: get().approvals.filter((a) => a.id !== id) });
  },
  reset: () => set({ availability: "unknown", message: "", status: null, approvals: [], runs: [], favourites: [], counts: null, upToDate: null, runsLoaded: false, reportNews: [], runsVersion: 0 }),
}));

// The checks every few seconds mostly bring back what's already here: only store what differs, so
// the screens that show it don't redraw for nothing.
function setIfChanged(next: Partial<State>) {
  const cur = useOperator.getState() as unknown as Record<string, unknown>;
  const diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) if (JSON.stringify(cur[k]) !== JSON.stringify(v)) diff[k] = v;
  if (Object.keys(diff).length) useOperator.setState(diff as Partial<State>);
}

export const SERVER_UPDATE = "Your server needs an update for this: update myapp-backend on it and restart it.";
// a route an older server doesn't have answers its catch-all 404; say what that means
const orUpdate = async <T>(p: Promise<T>): Promise<T> => {
  try {
    return await p;
  } catch (e) {
    const err = e as ApiError;
    if (err?.status === 404 && err?.code === "NOT_FOUND" && /nothing at that address/i.test(err.message)) {
      useOperator.setState({ upToDate: false });
      throw new ApiError(SERVER_UPDATE, "SERVER_UPDATE", 404);
    }
    throw e;
  }
};

// favourite / archive a conversation, or delete it; the first screen's list follows
export async function markChat(id: number, patch: { starred?: boolean; archived?: boolean }): Promise<Run> {
  const r = await orUpdate(api<{ run: Run }>("PATCH", `/operator/runs/${id}`, patch));
  useOperator.getState().loadRuns();
  return r.run;
}
// a conversation's new name (an older server answers "say starred or archived": it can't rename)
export async function renameChat(id: number, title: string): Promise<Run> {
  try {
    const r = await orUpdate(api<{ run: Run }>("PATCH", `/operator/runs/${id}`, { title }));
    useOperator.getState().loadRuns();
    return r.run;
  } catch (e) {
    const err = e as ApiError;
    if (err?.code === "NOTHING") throw new ApiError(SERVER_UPDATE, "SERVER_UPDATE", 400);
    throw e;
  }
}
export async function deleteChat(id: number): Promise<void> {
  await orUpdate(api("DELETE", `/operator/runs/${id}`));
  useOperator.setState((s) => ({ runs: s.runs.filter((r) => r.id !== id), favourites: s.favourites.filter((r) => r.id !== id) }));
  useOperator.getState().loadRuns();
}

// Your Claude Code sessions on claude.ai that the assistant can send work to. Anthropic has no way
// to list them, so you give each one once (its link and a name) and the server keeps the list.
export interface SavedClaudeSession {
  id: number;
  session_id: string;
  name: string;
  note: string;
  url: string;
  created_at: number;
  last_sent_at: number | null;
  last_message: string;
  last_report?: { status: ReportNotice["status"]; summary: string; pull_request: string | null; at: number } | null; // an older server says nothing
}
export const claudeSessionsOn = (st: OperatorStatus | null) => !!st?.features?.includes("claude_sessions");
// the server can take reports back from Claude (it knows its own public address)
export const claudeReportsOn = (st: OperatorStatus | null) => !!st?.features?.includes("claude_reports");
export async function listClaudeSessions(): Promise<SavedClaudeSession[]> {
  return (await orUpdate(api<{ sessions: SavedClaudeSession[] }>("GET", "/operator/claude-sessions"))).sessions;
}
export async function saveClaudeSession(input: { session: string; name: string; note?: string }): Promise<SavedClaudeSession> {
  return (await orUpdate(api<{ session: SavedClaudeSession }>("POST", "/operator/claude-sessions", input))).session;
}
export async function editClaudeSession(id: number, patch: { name?: string; note?: string }): Promise<SavedClaudeSession> {
  return (await orUpdate(api<{ session: SavedClaudeSession }>("PATCH", `/operator/claude-sessions/${id}`, patch))).session;
}
export async function forgetClaudeSession(id: number): Promise<void> {
  await orUpdate(api("DELETE", `/operator/claude-sessions/${id}`));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// a question that answers at once (something changed, or an older server that doesn't wait) is
// asked again no sooner than this after the last one began
export const APPROVALS_GAP_MS = 3000;
// after a failure: a little longer each time, up to two minutes
export const approvalsRetryMs = (failures: number) => Math.min(120000, 8000 * 2 ** Math.max(0, failures - 1));
// Keeps the list of waiting questions current while Redline runs (even with the window in the tray,
// so a question can be announced): one request held open on the server until a question comes or
// goes, or one of your Claude sessions reports back. A failure keeps the questions it knew (a
// network hiccup doesn't take the corner card away) and waits longer each time before asking again.
// Returns a function that stops it.
export function watchApprovals(): () => void {
  let alive = true;
  // the newest report from a Claude session already heard of: the first answer (asked without
  // waiting) says which, and only what comes after it is announced (older ones are in their chats)
  let reportsAfter: number | null = null;
  let first = true;
  let failures = 0;
  (async () => {
    while (alive) {
      const began = Date.now();
      const known = useOperator
        .getState()
        .approvals.map((a) => a.id)
        .join(",");
      try {
        const after = reportsAfter == null ? "" : `&reports_after=${reportsAfter}`;
        const r = await api<{ approvals: Approval[]; reports?: ReportNotice[]; reports_latest?: number }>("GET", `/operator/approvals?wait=${first ? 0 : 25}&known=${known}${after}`, undefined, { timeoutMs: 35000 });
        if (!alive) break;
        failures = 0;
        setIfChanged({ approvals: r.approvals, availability: "ready" });
        // an older server says nothing about reports
        if (typeof r.reports_latest === "number") {
          const news = (r.reports || []).filter((x) => reportsAfter != null && x.id > reportsAfter);
          reportsAfter = Math.max(reportsAfter ?? 0, r.reports_latest, ...news.map((x) => x.id));
          if (news.length) {
            useOperator.setState({ reportNews: news });
            void useOperator.getState().loadRuns();
          }
        }
        if (!first) {
          const left = APPROVALS_GAP_MS - (Date.now() - began);
          if (left > 0) await sleep(left);
        }
        first = false;
      } catch (e) {
        if (!alive) break;
        failures++;
        const a = availabilityOf(e);
        // the assistant can't be used now (off, paused, not yours): its questions can't be answered
        // either. A failure to reach it keeps what it knew.
        if (a.availability !== "error") useOperator.setState({ approvals: [], ...a });
        // not usable right now: look again later; a network hiccup: sooner, then less often
        await sleep(a.availability === "error" ? approvalsRetryMs(failures) : a.availability === "missing" ? 300000 : 60000);
      }
    }
  })();
  return () => {
    alive = false;
  };
}
