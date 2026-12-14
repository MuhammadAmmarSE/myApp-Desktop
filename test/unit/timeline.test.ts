import { describe, expect, it } from "vitest";
import { buildTimeline, isLegacyAnswer, keepSame, newestPage, PAGE_EVENTS, PAGE_TURNS, type OpEvent } from "@myapp/core";

const RUN = 7;
let id = 0;
const ev = (type: string, data: Record<string, unknown> = {}, run = RUN): OpEvent => ({ id: ++id, run_id: run, at: id * 1000, type, data }) as OpEvent;
function chat(turns: number, outputs = 3): OpEvent[] {
  const out: OpEvent[] = [];
  for (let t = 1; t <= turns; t++) {
    out.push(ev("user", { text: `turn ${t}` }));
    out.push(ev("tool", { call_id: `c${t}`, tool: "run_command", args: { command: "ls" } }));
    for (let o = 0; o < outputs; o++) out.push(ev("output", { text: `line ${o}\n` }));
    out.push(ev("tool_result", { call_id: `c${t}`, ok: true, summary: "Done" }));
    out.push(ev("reply", { text: `answer ${t}` }));
  }
  return out;
}

describe("a chat's newest page", () => {
  it("starts at the third-last of your messages, with the rest kept for later", () => {
    const events = chat(10);
    const { older, page } = newestPage(events, RUN);
    const users = page.filter((e) => e.type === "user");
    expect(users.length).toBe(PAGE_TURNS);
    expect(page[0].type).toBe("user");
    expect(older.concat(page)).toEqual(events);
  });
  it("is at most PAGE_EVENTS events when a turn is long", () => {
    const events = chat(2, 400);
    const { older, page } = newestPage(events, RUN);
    expect(page.length).toBe(PAGE_EVENTS);
    expect(older.length + page.length).toBe(events.length);
  });
  it("is everything when the chat is short, and nothing when it's empty", () => {
    const events = chat(2);
    expect(newestPage(events, RUN)).toEqual({ older: [], page: events });
    expect(newestPage([], RUN)).toEqual({ older: [], page: [] });
  });
  it("reads page after page back to the start, each once, in order", () => {
    const events = chat(11);
    let { older, page } = newestPage(events, RUN);
    let shown = page;
    let pages = 1;
    while (older.length) {
      ({ older, page } = newestPage(older, RUN));
      shown = page.concat(shown);
      pages++;
    }
    expect(shown).toEqual(events);
    expect(pages).toBe(4);
  });
  it("tells an older server's answer (no `more`) from a newer one's", () => {
    expect(isLegacyAnswer({})).toBe(true);
    expect(isLegacyAnswer({ more: false })).toBe(false);
    expect(isLegacyAnswer({ more: true })).toBe(false);
  });
});

describe("keeping unchanged messages", () => {
  it("keeps every item the same object when one new event comes in, and adds the new one", () => {
    const events = chat(5);
    const a = buildTimeline(events, RUN);
    const next = events.concat(ev("say", { text: "one more" }));
    const b = keepSame(a, buildTimeline(next, RUN));
    expect(b.length).toBe(a.length + 1);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBe(a[i]);
  });
  it("gives the very same list when nothing changed", () => {
    const events = chat(3);
    const a = buildTimeline(events, RUN);
    expect(keepSame(a, buildTimeline(events, RUN))).toBe(a);
  });
  it("replaces a step whose output grew or that finished, and only that one", () => {
    const events = chat(2).slice(0, -2); // the second turn's step still running, no reply yet
    const a = buildTimeline(events, RUN);
    const grown = keepSame(a, buildTimeline(events.concat(ev("output", { text: "more\n" })), RUN));
    const step = (items: typeof a) => items.find((x) => x.kind === "step" && x.callId === "c2");
    expect(step(grown)).not.toBe(step(a));
    expect(grown[0]).toBe(a[0]);
    const done = keepSame(grown, buildTimeline(events.concat(ev("output", { text: "more\n" }), ev("tool_result", { call_id: "c2", ok: true, summary: "Done" })), RUN));
    expect(step(done)).not.toBe(step(grown));
    expect((step(done) as any).status).toBe("ok");
  });
  it("notices an older step's question being answered", () => {
    const events = chat(2);
    events.splice(2, 0, ev("approval", { approval_id: 5, summary: "Run it?" }));
    const a = buildTimeline(events, RUN);
    const b = keepSame(a, buildTimeline(events.concat(ev("approval_decided", { approval_id: 5, decision: "approved" })), RUN));
    const step = (items: typeof a) => items.find((x) => x.kind === "step" && x.callId === "c1") as any;
    expect(step(b)).not.toBe(step(a));
    expect(step(b).ask.state).toBe("approved");
  });
});
