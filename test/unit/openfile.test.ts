// Opening a file the assistant sent: which kinds, judged by the name the system would see, and
// where the copy goes.
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "redline-open-"));
const openPath = vi.fn(async (_p: string) => "");
vi.mock("electron", () => ({ app: { getPath: () => dir }, shell: { openPath: (p: string) => openPath(p) } }));
const { opensHere, plainName } = await import("../../src/shared/files");
const { clearOpened, openFile } = await import("../../src/main/openfile");
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("opening a file the assistant sent", () => {
  it("opens what is read, never what runs", () => {
    for (const n of ["report.pdf", "Budget 2026.XLSX", "photo.jpeg", "list.csv", "site.zip"]) expect(opensHere(n), n).toBe(true);
    for (const n of ["setup.exe", "run.bat", "a.cmd", "x.ps1", "app.msi", "a.lnk", "a.sh", "a.AppImage", "a.dmg", "a.app", "a.jar", "a.js", "a.vbs", "page.html", "a.svg", "old.doc", "macro.xlsm", "noending", ".pdf", ""]) expect(opensHere(n), n).toBe(false);
    // as the system takes the name, not as it looks
    for (const n of ["report.pdf.exe", "report.pdf.exe. ", "report.exe...", "report.exe:.pdf ", "report\u202efdp.exe"]) expect(opensHere(n), n).toBe(n === "report.exe:.pdf ");
    expect(plainName("report.exe:.pdf ")).toBe("report.exe.pdf");
    expect(plainName("../../etc/passwd")).toBe("passwd");
    expect(plainName("..\\..\\x\\a.pdf")).toBe("a.pdf");
  });
  it("writes a copy of its own, opens it, and clears it", async () => {
    expect(await openFile({ name: "../notes.txt", data: b64("hello") })).toBeNull();
    const at = openPath.mock.calls[0][0];
    expect(path.basename(at)).toBe("notes.txt");
    expect(at.startsWith(path.join(dir, "redline-opened") + path.sep)).toBe(true);
    expect(fs.readFileSync(at, "utf8")).toBe("hello");
    clearOpened();
    expect(fs.existsSync(at)).toBe(false);
  });
  it("refuses a program, odd data and one that's too big, and says when nothing opens it", async () => {
    openPath.mockClear();
    expect(await openFile({ name: "setup.exe", data: b64("MZ") })).toMatch(/Save it first/);
    expect(await openFile({ name: "a.txt", data: "not base64!" })).toMatch(/couldn't be opened/);
    expect(await openFile({ name: "a.txt", data: "A".repeat(36 * 1024 * 1024) })).toMatch(/couldn't be opened/);
    expect(await openFile(undefined as never)).toMatch(/Save it first/);
    expect(openPath).not.toHaveBeenCalled();
    openPath.mockResolvedValueOnce("No application found");
    expect(await openFile({ name: "a.pdf", data: b64("x") })).toMatch(/no app that opens it/);
  });
});
