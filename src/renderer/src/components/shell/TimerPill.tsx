// The work timer in the title bar, on every page while one runs: the project, for how long, and Stop
// (which opens "Log time" with the minutes). Click it for the project, or when several run. It
// moves once a minute with the app's one clock; the seconds are on the project's page.
import clsx from "clsx";
import { Briefcase, ChevronDown, Square, Timer } from "lucide-react";
import { useRecords } from "@/store/records";
import { useNow } from "@/lib/clock";
import { minutesShort, runningTimers, stopAndLog } from "@/lib/work";
import { whenWord } from "@/lib/format";
import { navigate } from "@/lib/router";
import { Menu, type MenuItem } from "@/components/ui";
import type { RunningTimer } from "@shared/ipc";

// the same words until a timer starts, stops or is renamed: other changes don't redraw the bar
export const timersKey = (s: ReturnType<typeof useRecords.getState>) => JSON.stringify(runningTimers(s.lists.project));

export function TimerPill() {
  const key = useRecords(timersKey);
  const list = JSON.parse(key) as RunningTimer[];
  return list.length ? <Pill list={list} /> : null;
}

function Pill({ list }: { list: RunningTimer[] }) {
  const now = useNow(60000);
  const t = list[0];
  const run = (x: RunningTimer) => minutesShort(Math.floor(Math.max(0, now - x.from) / 60000));
  const items: MenuItem[] = list.flatMap((x, i): MenuItem[] => [
    ...(i ? [{ type: "separator" as const }] : []),
    { type: "label", label: `${x.name} · ${run(x)}, since ${whenWord(x.from)}` },
    { label: "Stop and log the time", icon: Square, onSelect: () => stopAndLog(x.id) },
    { label: "Open the project", icon: Briefcase, onSelect: () => navigate(`/work/${x.id}`) },
  ]);
  return (
    <div className="no-drag flex h-[26px] shrink-0 items-center rounded-full bg-accent-soft text-[12px] font-medium text-accent-text" data-testid="timer-pill">
      <Menu
        placement="bottom-end"
        items={items}
        trigger={(open, on) => (
          <button type="button" onClick={open} aria-label={`Timer on ${t.name}: ${run(t)}${list.length > 1 ? `, and ${list.length - 1} more` : ""}`} className={clsx("flex h-full items-center gap-1.5 rounded-full px-2 hover:bg-hover", on && "bg-hover")}>
            <Timer size={14} className="shrink-0" />
            <span className="hidden max-w-[130px] truncate min-[1320px]:block">{t.name}</span>
            <span className="whitespace-nowrap tnum">{run(t)}</span>
            {list.length > 1 && <span className="hidden text-[11px] opacity-80 min-[1000px]:block">+{list.length - 1}</span>}
            {list.length > 1 && <ChevronDown size={12} className="hidden shrink-0 min-[1000px]:block" />}
          </button>
        )}
      />
      {list.length === 1 && (
        <button type="button" aria-label={`Stop the timer on ${t.name}`} title="Stop and log the time" onClick={() => stopAndLog(t.id)} className="hidden h-full w-7 place-items-center rounded-full hover:bg-hover min-[860px]:grid">
          <Square size={11} fill="currentColor" />
        </button>
      )}
    </div>
  );
}
