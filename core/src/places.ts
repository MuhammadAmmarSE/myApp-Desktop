// Where a project lives: its code on GitHub, the address it's live at, its domains, the server it
// runs on and the Claude Code session that works on it. Worked out from what the records say (a
// project's code, live address, server and Claude session, a domain's project and server), so the
// project's page on both apps and the assistant answer "what runs where" the same way. What isn't
// said isn't made up: a session found by its name is marked as a guess.
import type { Rec } from "./kinds";
import { nudgeText } from "./nudges";
import { parseClaudeSession } from "./operator";

const live = <T extends { deleted?: unknown }>(list: T[] | undefined): T[] => (list || []).filter((r) => !r.deleted);

// "https://github.com/o/site.git", "git@github.com:o/site", "github.com/o/site/tree/x" and "o/site"
// are all o/site; on another host it keeps the host: "gitlab.com/o/site". "" when it isn't a repo.
export function repoName(text: string | null | undefined): string {
  let s = String(text || "").trim();
  if (!s || /\s/.test(s)) return "";
  s = s.replace(/^(git|ssh):\/\//i, "").replace(/^[\w.-]+@([\w.-]+)[:/]/, "$1/").replace(/^https?:\/\/([^@/]*@)?/i, "").replace(/^www\./i, "").replace(/[?#].*$/, "");
  const parts = s.split("/").filter(Boolean);
  const host = parts.length > 2 || /\.(com|org|net|io|dev)$/i.test(parts[0] || "") ? parts.shift()!.toLowerCase() : "github.com";
  if (parts.length < 2) return "";
  const name = `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`;
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) return "";
  return host === "github.com" ? name : `${host}/${name}`;
}
export const sameRepo = (a: string, b: string): boolean => !!a && a.toLowerCase() === b.toLowerCase();
export const repoLink = (text: string | null | undefined): string => {
  const r = repoName(text);
  return r ? `https://${r.split("/").length === 2 ? `github.com/${r}` : r}` : "";
};

// the host in an address ("https://Shop.example.com/x" -> "shop.example.com"), or ""
export function hostOf(url: string | null | undefined): string {
  const m = /^(?:https?:\/\/)?(?:[^@/\s]*@)?([a-z0-9.-]+)(?::\d+)?(?:[/?#].*)?$/i.exec(String(url || "").trim());
  const h = m ? m[1].toLowerCase().replace(/\.$/, "") : "";
  return h.includes(".") || h === "localhost" ? h : "";
}
const bare = (h: string) => h.replace(/^www\./, "");
export const sameHost = (a: string, b: string): boolean => !!a && bare(a) === bare(b);
const under = (host: string, domain: string) => !!host && !!domain && host.endsWith(`.${bare(domain)}`);

// one of the owner's Claude Code sessions as the server keeps it (Settings → Claude sessions)
export interface SavedSession {
  session_id: string;
  name: string;
  note?: string;
  url?: string;
}

export interface PlaceWorld {
  domain?: Rec<"domain">[];
  server?: Rec<"server">[];
  sessions?: SavedSession[];
}

export interface ProjectPlace {
  repo: string; // owner/name
  live: string; // the host it's live at
  domains: Rec<"domain">[]; // its own, and the one its live address is on
  servers: Rec<"server">[]; // the one it says, and the ones its domains point at
  session: { name: string; url: string; guess: boolean } | null;
}

export function projectPlace(project: Rec<"project">, world: PlaceWorld): ProjectPlace {
  const p = project.data;
  const host = hostOf(p.url);
  const repo = repoName(p.repo);
  const all = live(world.domain).filter((d) => !d.data.gone);
  const own = all.filter((d) => d.data.project_id === project.id || sameHost(host, hostOf(d.data.name)));
  // shop.example.com is on example.com, wherever example.com itself points
  const parents = all.filter((d) => !own.includes(d) && under(host, hostOf(d.data.name)));
  const on = new Set<string>([p.server_id, ...own.map((d) => d.data.server_id)].filter((x): x is string => !!x));
  return { repo, live: host, domains: own.concat(parents), servers: live(world.server).filter((s) => on.has(s.id) && !s.data.gone), session: sessionOf(project, repo, world.sessions || []) };
}

// The Claude session a project says is its own; else the only saved one whose name or note names
// its repository or the project itself.
function sessionOf(project: Rec<"project">, repo: string, sessions: SavedSession[]): ProjectPlace["session"] {
  const id = parseClaudeSession(project.data.claude_session || "");
  const link = (x: string) => `https://claude.ai/code/${x}`;
  if (id) return { name: sessions.find((s) => s.session_id === id)?.name || "", url: link(id), guess: false };
  const name = nudgeText(project.data.name);
  const words = (s: SavedSession) => `${s.name} ${s.note || ""}`;
  const byRepo = repo ? sessions.filter((s) => ` ${words(s).toLowerCase().replace(/[^\w./-]+/g, " ")} `.replace(/[.,] /g, " ").includes(` ${repo.toLowerCase()} `)) : [];
  const found = byRepo.length ? byRepo : name.length >= 3 ? sessions.filter((s) => ` ${nudgeText(words(s))} `.includes(` ${name} `)) : [];
  return found.length === 1 ? { name: found[0].name, url: link(found[0].session_id), guess: true } : null;
}

// what a server holds: the projects on it, and the domains that point at it
export function onServer(serverId: string, world: PlaceWorld & { project?: Rec<"project">[] }): { projects: Rec<"project">[]; domains: Rec<"domain">[] } {
  return {
    projects: live(world.project).filter((p) => projectPlace(p, world).servers.some((s) => s.id === serverId)),
    domains: live(world.domain).filter((d) => d.data.server_id === serverId && !d.data.gone),
  };
}

// where a project is, in a few words for the assistant
export function placeWords(v: ProjectPlace): string {
  const names = (list: { data: { name: string } }[]) => list.map((x) => x.data.name).join(", ");
  const elsewhere = v.domains.filter((d) => !sameHost(v.live, hostOf(d.data.name)));
  return [
    v.repo ? `code ${v.repo}` : "",
    v.live ? `live at ${v.live}` : "",
    elsewhere.length ? `on ${names(elsewhere)}` : "",
    v.servers.length ? `runs on ${names(v.servers)}` : "",
    v.session ? `Claude session${v.session.name ? ` “${v.session.name}”` : " linked"}${v.session.guess ? " (by its name)" : ""}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

// what a project doesn't say yet that would answer "what runs where"
export function placeGaps(v: ProjectPlace): string[] {
  return [v.repo ? "" : "where its code is", v.live ? "" : "the address it's live at", v.servers.length ? "" : "which server it runs on"].filter(Boolean);
}
