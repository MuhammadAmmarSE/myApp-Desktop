// A file the assistant sent, opened in the app this computer uses for it. The page only names it
// and hands over its bytes: a copy is written to a folder of its own in the system's temp folder
// and opened from there. Only kinds that are read, never ones that run: anything else is saved
// first, so opening it is a step you take yourself. Copies are cleared when Redline starts and on
// signing out.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { app, shell } from "electron";
import { opensHere, plainName } from "@shared/files";

const MAX_OPEN_FILE = 25 * 1024 * 1024;

const home = () => path.join(app.getPath("temp"), "redline-opened");
export function clearOpened() {
  try {
    fs.rmSync(home(), { recursive: true, force: true });
  } catch {
    /* one is still open in another app: next time */
  }
}

// -> null when it opened, or what went wrong in plain words
export async function openFile(input: { name: string; data: string }): Promise<string | null> {
  const name = plainName(input?.name);
  const data = String(input?.data || "");
  if (!opensHere(name)) return "This kind of file isn't opened from here. Save it first.";
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || (data.length * 3) / 4 > MAX_OPEN_FILE) return "That file couldn't be opened.";
  const dir = path.join(home(), crypto.randomUUID());
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, name);
  await fs.promises.writeFile(file, Buffer.from(data, "base64"), { mode: 0o600 });
  const failed = await shell.openPath(file);
  return failed ? "This computer has no app that opens it. Save it instead." : null;
}
