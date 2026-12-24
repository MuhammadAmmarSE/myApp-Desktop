// What a file's name says about opening it on this computer: used by the page (is there an Open
// button?) and by the main process, which decides.

// kinds that are read, never ones that run: no programs, no web pages or drawings with scripts in
// them, no older Office files that can carry macros
const READS = new Set("pdf txt md csv tsv json log xml yml yaml ics vcf rtf docx xlsx pptx odt ods odp png jpg jpeg gif webp bmp heic mp3 m4a wav ogg flac mp4 mov webm mkv zip".split(" "));

// the name as the system will take it: no folders, nothing Windows drops from the end (so
// "report.pdf.exe. " is judged as the program it is)
export const plainName = (name: unknown) =>
  (String(name ?? "").split(/[\\/]/).pop() || "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, "")
    .replace(/[. ]+$/, "")
    .replace(/^\.+/, "")
    .slice(-120) || "file";
export const opensHere = (name: unknown) => {
  const m = /[^.]\.([a-z0-9]+)$/i.exec(plainName(name));
  return !!m && READS.has(m[1].toLowerCase());
};
