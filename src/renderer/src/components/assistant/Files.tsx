// Files in a conversation, fetched from the server when they're wanted: the ones you sent (Save),
// and the ones the assistant sent you (a picture shows; Open and Save). Saving and opening go
// through the main process.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Download, ExternalLink, FileArchive, FileImage, FileSpreadsheet, FileText, File as FileIcon, Presentation } from "lucide-react";
import type { TimelineFile } from "@myapp/core";
import { Button, Skeleton, Spin, toast } from "@/components/ui";
import { PhotoEditor } from "@/components/assistant/PhotoEditor";
import { api } from "@/lib/api";
import { bridge } from "@/lib/bridge";
import { fileSize } from "@/lib/attachments";
import { opensHere } from "@shared/files";
import { lruCache } from "@/lib/lru";

// an icon for what a file is, from its kind or its name
function KindIcon({ f }: { f: TimelineFile }) {
  const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] || "").toLowerCase();
  if (f.kind === "xlsx" || ["xlsx", "xls", "csv", "tsv", "ods"].includes(ext)) return <FileSpreadsheet size={16} />;
  if (f.kind === "pptx" || ["pptx", "ppt", "key", "odp"].includes(ext)) return <Presentation size={16} />;
  if (f.kind === "image") return <FileImage size={16} />;
  if (["zip", "rar", "7z", "gz", "tar", "apk"].includes(ext)) return <FileArchive size={16} />;
  if (["pdf", "docx", "text"].includes(f.kind)) return <FileText size={16} />;
  return <FileIcon size={16} />;
}

type Fetched = { name: string; mime: string; data: string };
const fetchFile = (runId: number, f: TimelineFile) => api<{ file: Fetched }>("GET", `/operator/runs/${runId}/files/${f.id}`, undefined, { timeoutMs: 120000 }).then((r) => r.file);
async function saveFile(runId: number, f: TimelineFile) {
  try {
    const file = await fetchFile(runId, f);
    const where = await bridge.files.saveFile({ name: file.name, data: file.data });
    if (where) toast.success(`Saved ${file.name}`);
  } catch (e: any) {
    toast.error(e?.message || `Couldn't save “${f.name}”.`);
  }
}
async function openFile(runId: number, f: TimelineFile) {
  try {
    const file = await fetchFile(runId, f);
    const failed = await bridge.files.openFile({ name: file.name, data: file.data });
    if (failed) toast.error(failed);
  } catch (e: any) {
    toast.error(e?.message || `Couldn't open “${f.name}”.`);
  }
}

export function SentFiles({ runId, files }: { runId: number; files: TimelineFile[] }) {
  const [saving, setSaving] = useState<number | null>(null);
  const save = async (f: TimelineFile) => {
    setSaving(f.id);
    await saveFile(runId, f);
    setSaving(null);
  };
  return (
    <div className="flex flex-col items-end gap-1.5">
      {files.map((f) => (
        <div key={f.id} className="flex max-w-[320px] items-center gap-2.5 rounded-[12px] glass py-2 pl-2.5 pr-1.5 hairline" data-testid="sent-file">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent-text">
            <KindIcon f={f} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-text">{f.name}</span>
            <span className="block text-[11px] text-text3">{[f.pages ? `${f.pages} page${f.pages === 1 ? "" : "s"}` : "", f.bytes ? fileSize(f.bytes) : ""].filter(Boolean).join(" · ")}</span>
          </span>
          <button type="button" aria-label={`Save ${f.name}`} onClick={() => void save(f)} disabled={saving === f.id} className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-text2 hover:bg-hover hover:text-text disabled:opacity-60">
            {saving === f.id ? <Spin size={14} /> : <Download size={15} />}
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------- a file the assistant sent you ----------------

// pictures up to this show by themselves; the last few are kept (each is the whole file)
const SHOW_BYTES = 6 * 1024 * 1024;
const pictures = lruCache<string, Promise<string>>(12);
function loadPicture(runId: number, f: TimelineFile) {
  const key = `${runId}:${f.id}`;
  let p = pictures.get(key);
  if (!p) {
    p = fetchFile(runId, f).then((x) => `data:${x.mime};base64,${x.data}`);
    p.catch(() => pictures.delete(key));
    pictures.set(key, p);
  }
  return p;
}
function Preview({ runId, file }: { runId: number; file: TimelineFile }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let alive = true;
    loadPicture(runId, file).then(
      (u) => alive && setSrc(u),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [runId, file]);
  if (failed) return null; // the row under it still opens it, and says what's wrong
  if (!src) return <Skeleton className="h-52 w-72 rounded-[12px]" />;
  return (
    <>
      <button type="button" onClick={() => setLarge(true)} aria-label={`See ${file.name} large`} className="self-start">
        <motion.img initial={{ opacity: 0 }} animate={{ opacity: 1 }} src={src} alt="" className="max-h-64 max-w-full rounded-[12px] bg-surface2 object-contain hairline" />
      </button>
      <AnimatePresence>{large && <PhotoEditor src={src} name={file.name} onClose={() => setLarge(false)} />}</AnimatePresence>
    </>
  );
}

export function ReceivedFile({ runId, file, approved }: { runId: number; file: TimelineFile; approved?: boolean }) {
  const [busy, setBusy] = useState<"" | "open" | "save">("");
  const run = async (what: "open" | "save") => {
    setBusy(what);
    await (what === "open" ? openFile : saveFile)(runId, file);
    setBusy("");
  };
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="flex max-w-[440px] flex-col gap-2.5 self-start rounded-[14px] p-3 glass hairline" data-testid="received-file">
      {file.kind === "image" && file.bytes <= SHOW_BYTES && <Preview runId={runId} file={file} />}
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent-text">
          <KindIcon f={file} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-text" title={file.name}>
            {file.name}
          </span>
          <span className="block text-[11.5px] text-text3">{[file.pages ? `${file.pages} page${file.pages === 1 ? "" : "s"}` : "", file.bytes ? fileSize(file.bytes) : "", approved ? "You approved this" : ""].filter(Boolean).join(" · ")}</span>
        </span>
        {opensHere(file.name) && (
          <Button size="sm" variant="ghost" icon={ExternalLink} loading={busy === "open"} disabled={!!busy} onClick={() => void run("open")} aria-label={`Open ${file.name}`}>
            Open
          </Button>
        )}
        <Button size="sm" icon={Download} loading={busy === "save"} disabled={!!busy} onClick={() => void run("save")} aria-label={`Save ${file.name}`}>
          Save
        </Button>
      </div>
    </motion.div>
  );
}
