// One thing the assistant should remember about you: what it is, what kind of thing (a preference,
// a fact, a routine…), whether it's pinned (always in mind), until when it's true (for something
// temporary), a word or two it's about, and from when. The records it's about (set when the
// assistant proposed it, or by adding it from someone's page: preset { about }) stay as they are. Saving one that nearly repeats a memory you have changes
// that one instead (said before you save), so nothing is kept twice.
import { useState } from "react";
import { addDays, isoDate, MEMORY_TYPE_WORD, MEMORY_TYPES, memoryDuplicate, memoryMerged, memoryType, type MemoryData, type MemoryType, type Rec } from "@myapp/core";
import { Chip, DatePicker, Field, Input, Textarea, toast } from "@/components/ui";
import { useList, useRecords } from "@/store/records";
import { ChipRow, Form, FormFooter, Row2, SwitchRow } from "./kit";

export function MemoryForm({ rec, preset, close }: { rec: Rec<"memory"> | null; preset?: Record<string, any>; close: () => void }) {
  const all = useList("memory");
  const d: Partial<MemoryData> = rec?.data || {};
  const today = isoDate();
  const [text, setText] = useState(d.text || "");
  const [type, setType] = useState<MemoryType>(rec ? memoryType(d) : "fact");
  const [until, setUntil] = useState<string | null>(d.until || null);
  const [pinned, setPinned] = useState(!!d.pinned);
  const [topic, setTopic] = useState(d.topic || "");
  const [date, setDate] = useState<string | null>(d.date || null);
  const ok = !!text.trim();
  const dup = text.trim() ? memoryDuplicate(text, all, rec?.id) : null;
  const dupWords = !dup
    ? undefined
    : rec
      ? `Another memory says ${dup.same ? "this" : "nearly this"}: “${dup.memory.data.text}”.`
      : dup.same
        ? `You have this already: “${dup.memory.data.text}”.`
        : `Nearly the same as “${dup.memory.data.text}”: saving changes that one instead.`;

  const save = () => {
    if (!ok) return;
    const data: MemoryData = { text: text.trim(), type, until: until || null, pinned, topic: topic.trim() || undefined, date: date || null, related_ids: rec ? d.related_ids : preset?.about ? [preset.about] : undefined };
    const st = useRecords.getState();
    if (rec) {
      st.update<"memory">(rec.id, data);
      toast.success("Saved");
    } else if (dup?.same) {
      // kept already: from someone's page, it is now about them too
      const was = dup.memory.data.related_ids || [];
      if (!preset?.about || was.includes(preset.about)) toast("You have this already");
      else {
        st.update<"memory">(dup.memory.id, { related_ids: [...was, preset.about] });
        toast.success("Saved");
      }
    } else if (dup) {
      const was = dup.memory.data;
      st.update<"memory">(dup.memory.id, memoryMerged(was, data));
      toast.undo("Changed the one it nearly repeats", () => useRecords.getState().update<"memory">(dup.memory.id, () => was));
    } else {
      st.create("memory", data);
      toast.success("It will keep that in mind");
    }
    close();
  };
  const forget = rec
    ? () => {
        useRecords.getState().remove(rec.id);
        toast.undo("Forgotten", () => useRecords.getState().restore(rec));
        close();
      }
    : undefined;

  return (
    <Form footer={<FormFooter ok={ok} onSave={save} onCancel={close} onDelete={forget} deleteLabel="Forget" saveLabel={!rec && dup && !dup.same ? "Change that one" : "Save"} />}>
      <Field label="What to remember" hint={dupWords}>
        <Textarea value={text} onChange={setText} placeholder={preset?.name ? `Something about ${preset.name} worth remembering` : "e.g. I work from home on Fridays"} minRows={2} autoFocus />
      </Field>
      <Field label="What kind" hint={MEMORY_TYPE_WORD[type].hint}>
        <ChipRow options={MEMORY_TYPES.map((t) => ({ value: t, label: MEMORY_TYPE_WORD[t].name }))} value={type} onChange={setType} />
      </Field>
      {(type === "temporary" || until) && (
        <Field label="True until" hint="After this day the assistant stops using it; it stays here, under No longer applies.">
          <div className="flex flex-wrap items-center gap-1.5">
            <DatePicker value={until} onChange={setUntil} placeholder="No end" />
            <Chip active={until === addDays(today, 7)} onClick={() => setUntil(addDays(today, 7))}>
              In a week
            </Chip>
            <Chip active={until === addDays(today, 30)} onClick={() => setUntil(addDays(today, 30))}>
              In a month
            </Chip>
          </div>
        </Field>
      )}
      <SwitchRow title="Pinned" sub={pinned ? "Always in mind: it goes with every conversation." : "Brought up when it matters to what you ask. Preferences always go along."} checked={pinned} onChange={setPinned} />
      <Row2>
        <Field label="About">
          <Input value={topic} onChange={setTopic} placeholder="work, family, food… (optional)" />
        </Field>
        <Field label="From when">
          <DatePicker value={date} onChange={setDate} placeholder="No date" />
        </Field>
      </Row2>
    </Form>
  );
}
