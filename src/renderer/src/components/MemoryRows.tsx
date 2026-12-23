// What the assistant remembers about one person or project, on their page: click one to change it,
// right-click to forget it. The whole list is on the Memory page.
import { Pin, Pencil, Trash2 } from "lucide-react";
import { MEMORY_TYPE_WORD, memoryType, type Rec } from "@myapp/core";
import { Button, toast, useContextMenu } from "@/components/ui";
import { useRecords } from "@/store/records";
import { edit } from "@/store/ui";
import { navigate } from "@/lib/router";

export function MemoryRows({ list, max, empty }: { list: Rec<"memory">[]; max: number; empty: string }) {
  const ctx = useContextMenu();
  if (!list.length) return <p className="py-1 text-[13px] text-text3">{empty}</p>;
  const forget = (m: Rec<"memory">) => {
    useRecords.getState().remove(m.id);
    toast.undo("Forgotten", () => useRecords.getState().restore(m));
  };
  return (
    <>
      <div className="-mx-2 flex flex-col">
        {list.slice(0, max).map((m) => (
          <button
            key={m.id}
            type="button"
            data-memory={m.id}
            onClick={() => edit("memory", m)}
            onContextMenu={(e) =>
              ctx(e, [
                { label: "Edit", icon: Pencil, onSelect: () => edit("memory", m) },
                { type: "separator" },
                { label: "Forget", icon: Trash2, danger: true, onSelect: () => forget(m) },
              ])
            }
            className="flex items-start gap-2 rounded-[10px] px-2 py-1.5 text-left hover:bg-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13px]">{m.data.text}</span>
              <span className="block text-[11.5px] text-text3">{MEMORY_TYPE_WORD[memoryType(m.data)].name}</span>
            </span>
            {m.data.pinned && <Pin size={13} className="mt-1 shrink-0 text-accent-text" aria-label="Pinned" />}
          </button>
        ))}
      </div>
      {list.length > max && (
        <Button size="xs" variant="ghost" className="mt-1" onClick={() => navigate("/memory")}>
          All it remembers
        </Button>
      )}
    </>
  );
}
