// "Brief me": your day in one dialog, over whatever page you're on. Each part has its lines (click one
// to open what it's about), Read aloud says the whole of it, and "Choose what's in it" leaves parts
// out, on every device. Everything on it is a record of yours (core's brief): nothing is made up,
// and a day with nothing on it says so.
import { useState } from "react";
import clsx from "clsx";
import { BellRing, CalendarDays, CheckSquare, Coffee, ShoppingCart, SlidersHorizontal, Square, Volume2, type LucideIcon } from "lucide-react";
import { BRIEF_PARTS, BRIEF_PART_WORD, briefParts, briefSkip, MONTHS_LONG, WEEKDAYS_LONG, type BriefLine, type BriefSection } from "@myapp/core";
import { Button, Chip, Dialog } from "@/components/ui";
import { attentionIcon } from "@/lib/attention";
import { closeBrief, openBriefLine, readBrief, stopBrief, useBrief, useBriefDialog } from "@/lib/brief";
import { saveProfile, useDisplayName, useProfile } from "@/lib/profile";
import { useSpeaking } from "@/lib/speech";
import { useNow } from "@/lib/clock";

const SHOWN = 4; // lines of a part before "more"
const iconOf = (l: BriefLine): LucideIcon => {
  if (l.area === "event") return CalendarDays;
  if (l.area === "reminder" || l.area === "nudge") return BellRing;
  if (l.area === "buy") return ShoppingCart;
  if (l.area === "todo" && l.tone === "text") return CheckSquare;
  return attentionIcon({ area: l.area, tone: l.tone });
};
const TONE: Record<BriefLine["tone"], string> = { danger: "text-danger", warn: "text-warn", accent: "text-accent-text", success: "text-success", text: "text-text3" };

export function BriefHost() {
  const open = useBriefDialog((s) => s.open);
  return (
    <Dialog open={open} onClose={closeBrief} width={560} title="Your briefing" description={open ? <Day /> : undefined} footer={open ? <ReadAloud /> : undefined} initialFocus="[data-brief-read]">
      {open ? <Briefing /> : null}
    </Dialog>
  );
}

function Day() {
  const d = new Date(useNow(60000));
  return <>{`${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`}</>;
}

function ReadAloud() {
  const name = useDisplayName();
  const speaking = useSpeaking((s) => s.speaking);
  const said = useBriefDialog((s) => s.said);
  const reading = speaking && said;
  return (
    <Button data-brief-read variant={reading ? "secondary" : "primary"} icon={reading ? Square : Volume2} onClick={() => (reading ? stopBrief() : readBrief(name))}>
      {reading ? "Stop" : "Read aloud"}
    </Button>
  );
}

function Briefing() {
  const b = useBrief();
  const all = briefParts(useProfile()).length === BRIEF_PARTS.length;
  return (
    <div className="flex max-h-[56vh] flex-col gap-5 overflow-y-auto pr-1" data-testid="briefing">
      {(b.nothing || b.calm) && (
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-surface2 text-text2">
            <Coffee size={17} />
          </span>
          <div>
            <div className="text-[14px] font-medium">{b.calm || "Nothing in the parts you chose."}</div>
            {b.nothing && all && <div className="text-[12px] text-text3">Nothing late or coming up either.</div>}
          </div>
        </div>
      )}
      {b.sections.map((s) => (
        <Part key={s.part} section={s} />
      ))}
      {b.held > 0 && <p className="text-[12px] text-text3">A full day: practice and words wait for a lighter one.</p>}
      <Choose />
    </div>
  );
}

function Part({ section }: { section: BriefSection }) {
  const [all, setAll] = useState(false);
  const lines = all ? section.lines : section.lines.slice(0, SHOWN);
  const more = section.lines.length - lines.length;
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-accent-text">{section.title}</h3>
      <div className="-mx-2 flex flex-col">
        {lines.map((l) => {
          const Icon = iconOf(l);
          return (
            <button key={l.key} type="button" onClick={() => openBriefLine(l)} className="flex items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-hover">
              <Icon size={16} className={clsx("shrink-0", TONE[l.tone])} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] text-text">{l.title}</span>
                {l.detail && <span className="block truncate text-[12px] text-text3">{l.detail}</span>}
              </span>
            </button>
          );
        })}
        {more > 0 && (
          <button type="button" onClick={() => setAll(true)} className="self-start px-2 py-1.5 text-[12.5px] font-medium text-accent-text hover:underline">
            {more} more
          </button>
        )}
      </div>
    </section>
  );
}

// the parts, as chips; what's left out is kept in About you, so the assistant leaves it out too
function Choose() {
  const [open, setOpen] = useState(false);
  const profile = useProfile();
  const on = briefParts(profile);
  if (!open)
    return (
      <Button size="sm" variant="ghost" icon={SlidersHorizontal} className="self-start" onClick={() => setOpen(true)}>
        {`Choose what's in it${on.length < BRIEF_PARTS.length ? ` · ${on.length} of ${BRIEF_PARTS.length}` : ""}`}
      </Button>
    );
  return (
    <div className="rounded-[14px] border border-line p-4">
      <div className="mb-2.5 text-[13px] font-medium">What's in your briefing</div>
      <div className="flex flex-wrap gap-2">
        {BRIEF_PARTS.map((p) => (
          <Chip key={p} active={on.includes(p)} onClick={() => saveProfile({ brief_skip: briefSkip(profile, p, !on.includes(p)) })}>
            {BRIEF_PART_WORD[p].name}
          </Chip>
        ))}
      </div>
      <p className="mt-2.5 text-[12px] text-text3">The same on every device, and when you ask the assistant.</p>
    </div>
  );
}
