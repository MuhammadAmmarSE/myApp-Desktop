import type { Change } from "./assist";
import { isoDate } from "./dates";
import { whenWord } from "./format";

// Turns a conversation's events (and those of the Claude sessions it started) into what the screen
// shows: your messages, its answers, and one card per step with its question, output and result.
export interface OpEvent {
  id: number;
  run_id: number;
  at: number;
  type: string;
  data: Record<string, any>;
}

export type ApprovalState = "pending" | "approved" | "denied" | "expired" | "stopped" | "superseded"; // superseded: Claude moved on before the owner answered
export interface AskItem {
  approvalId: number;
  summary: string;
  detail: Record<string, any>;
  state: ApprovalState;
  note: string;
  at: number;
}
export interface ClaudeLine {
  id: number;
  kind: "say" | "tool" | "error" | "ask";
  text: string;
  tool?: string;
  ask?: AskItem;
}
export interface ClaudeSession {
  runId: number;
  title: string;
  status: "running" | "done" | "failed" | "stopped";
  lines: ClaudeLine[];
  result?: string;
  turns?: number;
  cost?: number;
  minutes?: number;
}
// changes to your records the assistant proposed in one step; you save the ones you keep
export interface ProposalItem {
  id: string; // the step's call id
  changes: Change[];
  dropped: { index: number; reason: string }[];
  // what you did with each change, by its place in the list
  decided: Record<number, { saved: boolean; recordId?: string }>;
  // only new nudges, and the owner lets the assistant save its own reminders: the app saves them
  // without asking (after checking that setting again itself)
  auto?: boolean;
}
export interface Step {
  kind: "step";
  id: number;
  callId: string;
  tool: string;
  args: Record<string, any>;
  status: "running" | "ok" | "failed";
  summary: string;
  output: string;
  exitCode?: number | null;
  change?: string;
  ask?: AskItem;
  claude?: ClaudeSession;
  proposal?: ProposalItem;
  file?: TimelineFile; // the file it sent you (send_file), to open or save
  at: number;
}
// a file sent with a message, or one the assistant sent you, as the timeline names it (where the server keeps it isn't said)
export type TimelineFile = { id: number; name: string; kind: string; bytes: number; pages: number | null };
const filesOf = (list: unknown): TimelineFile[] =>
  Array.isArray(list)
    ? list
        .filter((f): f is Record<string, unknown> => !!f && typeof f === "object" && Number((f as Record<string, unknown>).id) > 0)
        .map((f) => ({ id: Number(f.id), name: String(f.name || "file"), kind: String(f.kind || "other"), bytes: Number(f.bytes) || 0, pages: Number(f.pages) > 0 ? Number(f.pages) : null }))
    : [];

export type OpItem =
  | { kind: "user"; id: number; text: string; whileWorking: boolean; images: number[]; files: TimelineFile[]; at: number }
  | { kind: "say"; id: number; text: string; at: number }
  // voiced: read aloud line by line as it was written (speech events); the app doesn't read it again
  | { kind: "reply"; id: number; text: string; at: number; voiced?: boolean }
  | { kind: "error"; id: number; text: string; at: number }
  | { kind: "stopped"; id: number; at: number }
  | Compacted
  | ClaudeReport
  | Step;

// A long chat: the part before here now reaches the assistant as a summary (the server keeps what
// it sends the AI short). Nothing is deleted, and the assistant can read any of it again.
export interface Compacted {
  kind: "compacted";
  id: number;
  count: number; // the how-many-th summary of this chat
  summary: string;
  at: number;
}
// what the chat says about it, the same on the phone and the computer
export const compactedWords = (c: Compacted): { title: string; detail: string } => ({
  title: c.count > 1 ? "Summarised again to keep it quick" : "Earlier part summarised to keep it quick",
  detail: "From here on the assistant works from a summary of what came before. Nothing is deleted: everything is still here, and it can look back at any of it.",
});

// one of your Claude sessions on claude.ai reported back (what Claude says it did, as it said it)
export type ClaudeReportStatus = "done" | "needs_you" | "working" | "failed";
export interface ClaudeReport {
  kind: "claude_report";
  id: number;
  session: string;
  sessionUrl: string;
  status: ClaudeReportStatus;
  summary: string;
  pullRequest: string | null;
  at: number;
}
const REPORT_STATUSES: ClaudeReportStatus[] = ["done", "needs_you", "working", "failed"];
// what a report's status says, in a word or two
export const reportStatusWords = (s: string): string => (s === "done" ? "Finished" : s === "needs_you" ? "Needs you" : s === "working" ? "Still working" : s === "failed" ? "Couldn't do it" : "Reported");

const MAX_OUTPUT = 20000;

// A long chat opens on its newest page (the server's tail) and reads back a page at a time: a page
// read back goes before what's already there, in order, nothing twice.
export function withOlder(older: OpEvent[], events: OpEvent[]): OpEvent[] {
  const from = events.length ? events[0].id : Infinity;
  return older.filter((e) => e.id < from).concat(events);
}

// The server's newest page of a chat: the last PAGE_TURNS of your messages and everything after,
// at most PAGE_EVENTS events (myapp-backend src/operator/store.js page()). A server from before
// pages ignores `tail` and answers from the start, a page at a time (500), with no `more`: the
// apps then read it all quietly and split it here, showing the newest page and keeping the rest to
// show a page at a time as you scroll up, so a chat never scrolls through itself as it opens.
export const PAGE_TURNS = 3;
export const PAGE_EVENTS = 300;
// an older server's page this full may have more after it
export const LEGACY_FULL = 200;
export const isLegacyAnswer = (r: { more?: unknown }): boolean => typeof r.more !== "boolean";
export function newestPage(events: OpEvent[], conversationId: number): { older: OpEvent[]; page: OpEvent[] } {
  if (!events.length) return { older: [], page: [] };
  let start = 0;
  let turns = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.run_id === conversationId && e.type === "user" && ++turns === PAGE_TURNS) {
      start = i;
      break;
    }
  }
  if (events.length - start > PAGE_EVENTS) start = events.length - PAGE_EVENTS;
  return { older: events.slice(0, start), page: events.slice(start) };
}

// What an item says, to tell whether it changed. A step's output can be long (up to 20,000
// characters, cut from the front): its length and its end say whether it moved.
function itemSig(it: OpItem): string {
  if (it.kind !== "step") return JSON.stringify(it);
  const out = it.output || "";
  const c = it.claude;
  const claude = c ? [c.status, c.lines.length, c.lines.map((l) => (l.ask ? l.ask.state : "")).join(","), c.result || "", c.title, c.turns, c.cost, c.minutes].join("|") : "";
  const ask = it.ask ? [it.ask.state, it.ask.note, it.ask.summary].join("|") : "";
  return [it.id, it.status, it.summary, out.length, out.slice(-80), it.exitCode, JSON.stringify(it.change), ask, it.proposal ? JSON.stringify(it.proposal) : "", it.file ? it.file.id : "", JSON.stringify(it.args), claude].join("\u0001");
}

// The timeline is built again as each event comes in. This gives it back with every item that
// hasn't changed replaced by the one shown before (the same object), and the list itself when
// nothing changed at all, so a screen redraws only the rows that changed (a long chat stays quick).
export function keepSame(prev: OpItem[], next: OpItem[]): OpItem[] {
  if (!prev.length) return next;
  const before = new Map<number, OpItem>();
  for (const it of prev) before.set(it.id, it);
  let same = prev.length === next.length;
  const out = next.map((it, i) => {
    const old = before.get(it.id);
    if (old && old.kind === it.kind && itemSig(old) === itemSig(it)) {
      if (prev[i] !== old) same = false;
      return old;
    }
    same = false;
    return it;
  });
  return same ? prev : out;
}

export function buildTimeline(events: OpEvent[], conversationId: number): OpItem[] {
  const items: OpItem[] = [];
  const steps = new Map<string, Step>(); // call id -> step
  const asks = new Map<number, AskItem>(); // approval id -> question
  const sessions = new Map<number, ClaudeSession>(); // claude run id -> session
  let open: Step | null = null; // the step the conversation is on

  const sessionOf = (runId: number, title = "Claude Code") => {
    let s = sessions.get(runId);
    if (!s) {
      s = { runId, title, status: "running", lines: [] };
      sessions.set(runId, s);
      if (open && open.tool === "claude_task" && !open.claude) open.claude = s;
    }
    return s;
  };

  for (const e of events) {
    const d = e.data || {};
    if (e.run_id !== conversationId) {
      // a Claude session's own events
      const s = sessionOf(e.run_id);
      if (e.type === "claude_say") s.lines.push({ id: e.id, kind: "say", text: String(d.text || "") });
      else if (e.type === "claude_tool") s.lines.push({ id: e.id, kind: "tool", tool: d.tool, text: String(d.detail || "") });
      else if (e.type === "claude_tool_error") s.lines.push({ id: e.id, kind: "error", text: String(d.text || "") });
      else if (e.type === "approval") {
        const ask: AskItem = { approvalId: d.approval_id, summary: d.summary, detail: d.detail || {}, state: "pending", note: "", at: e.at };
        asks.set(d.approval_id, ask);
        s.lines.push({ id: e.id, kind: "ask", text: d.summary, ask });
      } else if (e.type === "approval_decided") {
        const a = asks.get(d.approval_id);
        if (a) Object.assign(a, { state: d.decision, note: d.note || "" });
      } else if (e.type === "claude_done") Object.assign(s, { status: d.ok ? "done" : "failed", result: d.result, turns: d.turns, cost: d.cost_usd, minutes: d.minutes });
      else if (e.type === "claude_timeout") s.lines.push({ id: e.id, kind: "error", text: `Stopped after ${d.minutes} minutes.` });
      continue;
    }
    switch (e.type) {
      case "user":
        items.push({ kind: "user", id: e.id, text: String(d.text || ""), whileWorking: !!d.while_working, images: Array.isArray(d.images) ? d.images.map(Number).filter(Boolean) : [], files: filesOf(d.files), at: e.at });
        break;
      case "say":
        items.push({ kind: "say", id: e.id, text: String(d.text || ""), at: e.at });
        break;
      case "reply":
        open = null;
        items.push(Object.assign({ kind: "reply" as const, id: e.id, text: String(d.text || ""), at: e.at }, d.voiced === true ? { voiced: true } : {}));
        break;
      case "error":
        items.push({ kind: "error", id: e.id, text: String(d.text || ""), at: e.at });
        break;
      case "stopped":
        if (open && open.status === "running") open.status = "failed";
        open = null;
        items.push({ kind: "stopped", id: e.id, at: e.at });
        break;
      case "compacted":
        items.push({ kind: "compacted", id: e.id, count: Math.max(1, Number(d.count) || 1), summary: String(d.summary || ""), at: e.at });
        break;
      case "claude_report":
        items.push({
          kind: "claude_report",
          id: e.id,
          session: String(d.session || "Claude"),
          sessionUrl: /^https:\/\/claude\.ai\//.test(String(d.session_url || "")) ? String(d.session_url) : "",
          status: REPORT_STATUSES.includes(d.status) ? d.status : "working",
          summary: String(d.summary || ""),
          pullRequest: /^https:\/\/github\.com\//.test(String(d.pull_request || "")) ? String(d.pull_request) : null,
          at: e.at,
        });
        break;
      case "tool": {
        const s: Step = { kind: "step", id: e.id, callId: d.call_id, tool: d.tool, args: d.args || {}, status: "running", summary: "", output: "", at: e.at };
        steps.set(d.call_id, s);
        items.push(s);
        open = s;
        break;
      }
      case "approval": {
        const ask: AskItem = { approvalId: d.approval_id, summary: d.summary, detail: d.detail || {}, state: "pending", note: "", at: e.at };
        asks.set(d.approval_id, ask);
        if (open && !open.ask) open.ask = ask;
        break;
      }
      case "approval_decided": {
        const a = asks.get(d.approval_id);
        if (a) Object.assign(a, { state: d.decision, note: d.note || "" });
        break;
      }
      case "output":
        if (open) {
          open.output += String(d.text || "");
          if (open.output.length > MAX_OUTPUT) open.output = "…" + open.output.slice(-MAX_OUTPUT);
        }
        break;
      case "command_done":
        if (open) open.exitCode = d.exit_code;
        break;
      case "wrote":
        if (open) open.change = d.change;
        break;
      case "file": {
        const s = steps.get(d.call_id);
        const [f] = filesOf([d.file]);
        if (s && f) s.file = f;
        break;
      }
      case "claude":
        if (d.status === "started") sessionOf(d.run_id, d.title);
        else {
          const s = sessionOf(d.run_id, d.title);
          if (s.status === "running") s.status = d.status;
        }
        break;
      case "proposal": {
        const s = steps.get(d.call_id);
        if (s) s.proposal = { id: String(d.call_id), changes: Array.isArray(d.changes) ? d.changes : [], dropped: Array.isArray(d.dropped) ? d.dropped : [], decided: {}, auto: d.auto === true || undefined };
        break;
      }
      case "proposal_decided": {
        const s = steps.get(d.call_id);
        if (s && s.proposal) for (const r of Array.isArray(d.results) ? d.results : []) if (typeof r.index === "number" && !s.proposal.decided[r.index]) s.proposal.decided[r.index] = { saved: !!r.saved, recordId: r.record_id || undefined };
        break;
      }
      case "tool_result": {
        const s = steps.get(d.call_id);
        if (s) Object.assign(s, { status: d.ok ? "ok" : "failed", summary: String(d.summary || "") });
        break;
      }
      default:
        break;
    }
  }
  return items;
}

// Where a chat shows the time, quietly between messages: before the first, after a pause of half an
// hour, and when a new day starts. -> Map(item id -> "Today, 2:05pm")
export function timeMarks(items: OpItem[], gapMs = 30 * 60000): Map<number, string> {
  const marks = new Map<number, string>();
  let prev = 0;
  for (const it of items) {
    if (!(it.at > 0)) continue;
    if (!prev || it.at - prev >= gapMs || isoDate(new Date(it.at)) !== isoDate(new Date(prev))) marks.set(it.id, whenWord(it.at));
    prev = it.at;
  }
  return marks;
}

// the conversation's question that is waiting for you right now, if any
export const pendingAsks = (items: OpItem[]): AskItem[] => {
  const out: AskItem[] = [];
  for (const it of items) {
    if (it.kind !== "step") continue;
    if (it.ask && it.ask.state === "pending") out.push(it.ask);
    for (const l of it.claude?.lines || []) if (l.ask && l.ask.state === "pending") out.push(l.ask);
  }
  return out;
};

const TITLES: Record<string, string> = {
  run_command: "Command",
  read_file: "Read a file",
  write_file: "Wrote a file",
  send_file: "Sent you a file",
  github: "GitHub",
  set_repo_secret: "Repository secret",
  dns: "DNS",
  claude_task: "Claude Code",
  claude_sessions: "Looked at your Claude sessions",
  claude_save_session: "Saved a Claude session",
  claude_send: "Sent to a Claude session",
  claude_read: "Read a Claude session",
  earlier_steps: "Looked back in this chat",
  find_records: "Looked through your records",
  get_records: "Read your records",
  money_totals: "Added up your money",
  my_overview: "Looked at your day",
  propose_changes: "Changes for you to save",
  app_guide: "Looked up how the app works",
  project_map: "Looked at what runs where",
};

// what a step card says in one line, and what it shows in code type underneath
export function describeStep(s: Step): { title: string; code: string; why: string } {
  const a = s.args || {};
  const title = TITLES[s.tool] || s.tool;
  if (s.tool === "run_command") return { title, code: a.command || "", why: a.why || "" };
  if (s.tool === "read_file") return { title, code: a.path || "", why: "" };
  if (s.tool === "write_file") return { title: a.append ? "Added to a file" : title, code: a.path || "", why: a.why || "" };
  // (one that was sent shows as the file itself: this is the step before, or when it wasn't)
  if (s.tool === "send_file") return { title: s.status === "ok" ? title : s.status === "failed" ? "A file, not sent" : s.ask && s.ask.state === "pending" ? "A file to send you" : "Sending you a file", code: a.path || a.name || "", why: a.why || "" };
  if (s.tool === "github") {
    const m = String(a.method).toUpperCase() === "PUT" && /\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/merge\/?$/.exec(String(a.path || ""));
    if (m) return { title: s.status === "ok" ? "Merged a pull request" : "Merge a pull request", code: `${m[1]} #${m[2]}`, why: a.why || "" };
  }
  if (s.tool === "project_map") return { title: a.check ? "Checked what runs where" : title, code: a.project || "", why: "" };
  if (s.tool === "github") return { title, code: `${a.method || "GET"} ${a.path || ""}`, why: a.why || "" };
  if (s.tool === "set_repo_secret") return { title, code: `${a.name} → ${a.repo}`, why: a.why || "" };
  if (s.tool === "dns") return { title, code: `${a.action} ${a.type || ""} ${a.name ? `${a.name}.` : ""}${a.domain || ""}${a.data ? ` → ${a.data}` : ""}`.replace(/\s+/g, " "), why: a.why || "" };
  if (s.tool === "find_records") return { title, code: [a.query ? `"${a.query}"` : "", (a.kinds || []).join(", ")].filter(Boolean).join(" in ") || "everything", why: "" };
  if (s.tool === "money_totals") return { title, code: [a.from, a.to].filter(Boolean).join(" to ") || "this month", why: "" };
  if (s.tool === "get_records" || s.tool === "my_overview") return { title, code: "", why: "" };
  if (s.tool === "app_guide") return { title, code: a.topic ? `"${a.topic}"` : "", why: "" };
  if (s.tool === "propose_changes") return { title, code: "", why: a.why || "" };
  // a Claude session on the server (older conversations) says its own title
  if (s.tool === "claude_task") return { title, code: s.claude ? "" : a.title || "", why: "" };
  if (s.tool === "claude_send") {
    // an answer to something Claude asked waits for the owner's yes first
    if (s.ask && a.session) {
      const st = s.ask.state;
      const t = st === "pending" ? `Answer for “${a.session}”` : st === "approved" ? `Answered “${a.session}” on Claude` : `Answer for “${a.session}”, not sent`;
      return { title: t, code: a.message || "", why: "" };
    }
    return { title: a.session ? `Sent to “${a.session}” on Claude` : title, code: a.message || "", why: "" };
  }
  if (s.tool === "claude_save_session") return { title, code: [a.name, a.note].filter(Boolean).join(" · "), why: "" };
  if (s.tool === "claude_read") return { title: a.session ? `Read “${a.session}” on Claude` : title, code: "", why: "" };
  if (s.tool === "earlier_steps") {
    const words = a.query ? `"${a.query}"` : "";
    const from = Number(a.from) || 0;
    const to = Number(a.to) || from;
    return { title, code: words || (from ? (to > from ? `steps ${from}–${to}` : `step ${from}`) : ""), why: "" };
  }
  return { title, code: "", why: "" };
}

// The pull request a question is about ("Merge #7 …"), as the server read it from GitHub: what's in
// it, how much it changes, and whether its checks passed. null when the question isn't a merge.
export interface PullRequestCard {
  title: string; // "Add a contact page"
  number: number;
  url: string;
  where: string; // "o/site · claude/contact → main"
  size: string; // "3 commits, 2 files, +41 −6"
  checks: { text: string; tone: "success" | "warn" | "danger" | "muted" };
  files: { file: string; change: string }[];
  more: number; // files not listed
  commit: string; // only this one is merged
}
export function pullRequestCard(detail: Record<string, any> | null | undefined): PullRequestCard | null {
  const p = detail && detail.pull_request;
  if (!p || typeof p !== "object" || !p.number || !p.repo) return null;
  const n = (v: unknown) => (Number(v) > 0 ? Math.round(Number(v)) : 0);
  const many = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const files = (Array.isArray(p.changed) ? p.changed : [])
    .filter((f: any) => f && typeof f.file === "string")
    .slice(0, 8)
    .map((f: any) => ({ file: f.file as string, change: `+${n(f.added)} −${n(f.removed)}` }));
  const k = p.checks;
  const failing: string[] = k && Array.isArray(k.failing) ? k.failing.map(String) : [];
  const checks: PullRequestCard["checks"] = !k
    ? { text: "Its checks couldn't be read", tone: "warn" }
    : n(k.failed)
      ? { text: `${many(n(k.failed), "check")} failed${failing.length ? `: ${failing.join(", ")}` : ""}${n(k.running) ? `; ${n(k.running)} still running` : ""}`, tone: "danger" }
      : n(k.running)
        ? { text: `${many(n(k.running), "check")} still running${n(k.passed) ? `, ${n(k.passed)} passed` : ""}`, tone: "warn" }
        : n(k.passed)
          ? { text: n(k.passed) === 1 ? "Its check passed" : n(k.passed) === 2 ? "Both checks passed" : `All ${n(k.passed)} checks passed`, tone: "success" }
          : { text: "No checks ran on it", tone: "muted" };
  return {
    title: String(p.title || `Pull request #${p.number}`),
    number: n(p.number),
    url: /^https:\/\//.test(String(p.url || "")) ? String(p.url) : "",
    where: `${p.repo} · ${p.from || "?"} → ${p.into || "?"}`,
    size: [n(p.commits) ? many(n(p.commits), "commit") : "", n(p.files) ? many(n(p.files), "file") : "", `+${n(p.additions)} −${n(p.deletions)}`].filter(Boolean).join(", "),
    checks,
    files,
    more: Math.max(0, n(p.files) - files.length),
    commit: String(p.commit || ""),
  };
}

// Your Claude Code sessions on claude.ai: the session's ID from what you paste (its ID, or its
// claude.ai/code link, with or without anything after it), or null. The server checks the same.
const CLAUDE_ID = /^(?:session|cse)_[A-Za-z0-9_-]{4,90}$/;
export function parseClaudeSession(input: string): string | null {
  const s = String(input || "").trim();
  if (!s) return null;
  if (CLAUDE_ID.test(s)) return s;
  const m = /^(?:https?:\/\/)?(?:www\.)?claude\.ai\/code\/((?:session|cse)_[A-Za-z0-9_-]{4,90})(?:[/?#].*)?$/i.exec(s);
  return m ? m[1] : null;
}
// the link in a step's result ("Sent to “website”. Its answer shows in the session: https://claude.ai/…")
export const claudeLinkIn = (text: string | undefined): string | null => {
  const m = /https:\/\/claude\.ai\/[^\s)]+/.exec(String(text || ""));
  return m ? m[0] : null;
};
