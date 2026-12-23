// What the assistant remembers about you, grouped by kind: pinned ones first (always in mind), then
// preferences, facts, routines, goals, decisions and things true only for now; ones past their end
// date sit at the bottom under "No longer applies" (the assistant leaves them out). It proposes new
// ones in a chat (kept only if you save them); here you read them, search them, add your own, change
// them, pin them, or forget them (with Undo). Several can be chosen at once (Ctrl/⌘-click,
// Shift-click) to pin or forget together.
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { Brain, CalendarCheck, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import { describeRecord, isoDate, MEMORY_TYPE_WORD, memoryDateWord, memoryExpired, memoryGroups, memoryType, memoryUntilWord, nudgeText, type Rec } from "@myapp/core";
import { Button, Card, CardTitle, Chip, Empty, Input, Page, PageHeader, toast, useContextMenu } from "@/components/ui";
import { BulkBar } from "@/components/BulkBar";
import { useList, useRecords } from "@/store/records";
import { edit } from "@/store/ui";
import { useListNav } from "@/lib/listNav";
import { plural } from "@/lib/format";
import { rise } from "@/theme/motion";

type M = Rec<"memory">;
const lower = (w: string) => w.replace(/\b(Today|Yesterday|Tomorrow)\b/, (x) => x.toLowerCase());

export default function Memory() {
  const all = useList("memory");
  const byId = useRecords((s) => s.byId);
  const today = isoDate();
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const ctx = useContextMenu();

  const live = useMemo(() => all.filter((m) => !m.deleted), [all]);
  const topics = useMemo(() => [...new Set(live.map((m) => m.data.topic).filter((t): t is string => !!t))].sort(), [live]);
  // what each one is about, for its line and for search
  const aboutOf = (m: M) => {
    const out: string[] = [];
    for (const id of m.data.related_ids || []) {
      const r = byId[id] as unknown as Rec | undefined;
      if (r && !r.deleted) out.push(describeRecord(r.kind, r.data).title);
    }
    return out;
  };
  const groups = useMemo(() => {
    const words = nudgeText(q).split(" ").filter(Boolean);
    const hit = (m: M) => {
      if (topic && m.data.topic !== topic) return false;
      if (!words.length) return true;
      const hay = nudgeText([m.data.text, m.data.topic || "", MEMORY_TYPE_WORD[memoryType(m.data)].name, ...aboutOf(m)].join(" "));
      return words.every((w) => hay.includes(w));
    };
    return memoryGroups(live.filter(hit), today);
    // aboutOf reads byId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, q, topic, today, byId]);
  const shown = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const pinnedCount = live.filter((m) => m.data.pinned && !memoryExpired(m.data, today)).length;
  const endedCount = live.filter((m) => memoryExpired(m.data, today)).length;

  const detailOf = (m: M, inPinned: boolean) => {
    const parts: string[] = [];
    if (inPinned) parts.push(MEMORY_TYPE_WORD[memoryType(m.data)].name);
    if (m.data.topic) parts.push(`About ${m.data.topic}`);
    const about = aboutOf(m);
    if (about.length) parts.push(about.length > 2 ? `${about.slice(0, 2).join(", ")} +${about.length - 2}` : about.join(", "));
    const when = memoryDateWord(m.data.date, today);
    if (when) parts.push(`from ${lower(when)}`);
    const until = memoryUntilWord(m.data, today);
    if (until) parts.push(lower(until));
    return parts.join(" · ");
  };

  const forget = (list: M[]) => {
    if (!list.length) return;
    const st = useRecords.getState();
    for (const m of list) st.remove(m.id);
    toast.undo(list.length === 1 ? "Forgotten" : `Forgot ${plural(list.length, "memory", "memories")}`, () => {
      for (const m of list) useRecords.getState().restore(m);
    });
  };
  const setPinned = (list: M[], pinned: boolean) => {
    const was = list.map((m) => [m.id, !!m.data.pinned] as const);
    const st = useRecords.getState();
    for (const m of list) st.update<"memory">(m.id, { pinned });
    toast.undo(pinned ? (list.length === 1 ? "Pinned: it goes with every conversation" : `Pinned ${list.length}`) : list.length === 1 ? "Unpinned" : `Unpinned ${list.length}`, () => {
      for (const [id, p] of was) useRecords.getState().update<"memory">(id, { pinned: p });
    });
  };
  const stillTrue = (m: M) => {
    const until = m.data.until;
    useRecords.getState().update<"memory">(m.id, { until: null });
    toast.undo("It applies again, with no end date", () => useRecords.getState().update<"memory">(m.id, { until }));
  };
  const menu = (m: M) => [
    { label: "Edit", icon: Pencil, onSelect: () => edit("memory", m) },
    m.data.pinned ? { label: "Unpin", icon: PinOff, onSelect: () => setPinned([m], false) } : { label: "Pin: always in mind", icon: Pin, onSelect: () => setPinned([m], true) },
    ...(memoryExpired(m.data, today) ? [{ label: "Still true", icon: CalendarCheck, onSelect: () => stillTrue(m) }] : []),
    { type: "separator" as const },
    { label: "Forget", icon: Trash2, danger: true, onSelect: () => forget([m]) },
  ];
  const nav = useListNav(shown, {
    selector: (id) => `[data-memory="${id}"]`,
    onOpen: (m) => edit("memory", m),
    onDelete: forget,
    onToggle: (list) => setPinned(list, !list.every((m) => m.data.pinned)),
    onNew: () => edit("memory"),
  });
  const chosen = shown.filter((m) => nav.selected.has(m.id));

  return (
    <Page width="normal">
      <PageHeader
        eyebrow="The assistant"
        title="What it remembers"
        icon={Brain}
        subtitle={live.length ? [plural(live.length - endedCount, "memory", "memories"), pinnedCount ? `${pinnedCount} pinned` : "", endedCount ? `${endedCount} no longer apply` : ""].filter(Boolean).join(" · ") : "Nothing yet"}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => edit("memory")} kbd="N">
            Remember something
          </Button>
        }
      />
      {!live.length ? (
        <Card>
          <Empty icon={Brain} title="Nothing yet" body="Tell the assistant about yourself (how you like things, your routines, what matters) and it offers to remember it. Or add something here." />
        </Card>
      ) : (
        <>
          <motion.p {...rise(0)} className="mb-4 max-w-[720px] text-[13px] text-text2">
            The assistant keeps these in mind when it answers you. Pinned ones and your preferences go with every conversation; the rest when they matter to what you ask. Ones past their end date are left out.
          </motion.p>
          <motion.div {...rise(1)} className="mb-4 flex flex-wrap items-center gap-2">
            <div className="w-[280px]">
              <Input icon={Search} value={q} onChange={setQ} size="sm" placeholder="Search what it remembers" aria-label="Search what it remembers" />
            </div>
            {topics.length > 1 && (
              <div className="flex flex-wrap gap-1">
                <Chip active={!topic} onClick={() => setTopic(null)}>
                  All
                </Chip>
                {topics.map((t) => (
                  <Chip key={t} active={topic === t} onClick={() => setTopic(topic === t ? null : t)}>
                    {t}
                  </Chip>
                ))}
              </div>
            )}
          </motion.div>
          {!shown.length ? (
            <Card>
              <Empty icon={Search} title="Nothing matches" body="Try other words, or clear the search." />
            </Card>
          ) : (
            <div className="flex flex-col gap-4" data-testid="memory-groups">
              {groups.map((g, gi) => (
                <motion.div key={g.key} {...rise(Math.min(gi + 2, 6))} data-memory-group={g.key}>
                  <Card className={clsx(g.key === "ended" && "opacity-80")}>
                    <CardTitle title={g.title} icon={g.key === "pinned" ? Pin : undefined} sub={g.key === "ended" ? "Past their end date: the assistant leaves these out" : plural(g.items.length, "memory", "memories")} />
                    <AnimatePresence initial={false}>
                      {g.items.map((m) => {
                        const on = nav.active === m.id || nav.selected.has(m.id);
                        const detail = detailOf(m, g.key === "pinned");
                        return (
                          <motion.div
                            key={m.id}
                            layout="position"
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, transition: { duration: 0.14 } }}
                            data-memory={m.id}
                            onClick={(e) => nav.click(m, e)}
                            onContextMenu={(e) => ctx(e, menu(m))}
                            className={clsx("group -mx-2 flex cursor-pointer items-center gap-3 rounded-[10px] border-b border-line/60 px-2 py-2.5 last:border-0", on ? "bg-hover shadow-[inset_0_0_0_1.5px_var(--c-accent)]" : "hover:bg-hover")}
                          >
                            <span className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-[10px] hairline", m.data.pinned ? "bg-accent-soft text-accent-text" : "bg-surface2 text-text2")}>
                              {m.data.pinned ? <Pin size={15} /> : <Brain size={16} />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className={clsx("text-[13.5px]", g.key === "ended" && "text-text2")}>{m.data.text}</div>
                              {detail && <div className="truncate text-[12px] text-text3">{detail}</div>}
                            </div>
                            <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                              {g.key === "ended" && (
                                <Button size="xs" variant="ghost" icon={CalendarCheck} onClick={(e) => (e.stopPropagation(), stillTrue(m))}>
                                  Still true
                                </Button>
                              )}
                              <Button size="xs" variant="ghost" icon={m.data.pinned ? PinOff : Pin} onClick={(e) => (e.stopPropagation(), setPinned([m], !m.data.pinned))}>
                                {m.data.pinned ? "Unpin" : "Pin"}
                              </Button>
                              <Button size="xs" variant="ghost" onClick={(e) => (e.stopPropagation(), forget([m]))}>
                                Forget
                              </Button>
                            </div>
                          </motion.div>
                        );
                      })}
                    </AnimatePresence>
                  </Card>
                </motion.div>
              ))}
            </div>
          )}
        </>
      )}
      <BulkBar count={chosen.length} total={shown.length} onAll={nav.selectAll} onClear={nav.clear}>
        <Button size="sm" variant="ghost" icon={Pin} onClick={() => setPinned(chosen, true)}>
          Pin
        </Button>
        <Button size="sm" variant="ghost" icon={PinOff} onClick={() => setPinned(chosen, false)}>
          Unpin
        </Button>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => forget(chosen)}>
          Forget
        </Button>
      </BulkBar>
    </Page>
  );
}
