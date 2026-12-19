import { randomUUID } from "node:crypto";
import {
  chmodSync,
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

/** The file as it was read: the bytes a copy and a later comparison need, and how it is laid out. */
interface SettingsFile {
  bytes: Buffer;
  text: string;
  mode: number;
}

/** What the hooks file of an agent is, and whether Menisk may change it. */
type Found =
  | { kind: "no-agent" }
  /** Not Menisk's to write: `because` is the reason, in words; `at` is the link that is a folder on the way, when it is. */
  | { kind: "left"; because: string; at?: string }
  /** `file` is undefined when the agent has no file yet. */
  | { kind: "readable"; settings: unknown; file: SettingsFile | undefined };

/** A file system error on the person's file: one more reason to leave it alone. */
export const isFileSystemError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && typeof (error as NodeJS.ErrnoException).code === "string";

/** The agent leaves its folder behind the first time it runs: without it, there is nobody to hook. */
export function readHookFile(path: string, agentFolder = dirname(path)): Found {
  const folder = lstatOrNothing(agentFolder);
  if (!folder) return { kind: "no-agent" };
  // A link belongs to whoever keeps what it points to (a folder of dotfiles): never written through,
  // wherever it is on the way from the folder of the agent to the file.
  const stat = lstatOrNothing(path);
  const link = linkOnTheWay(agentFolder, path);
  if (folder.isSymbolicLink() || link) {
    return {
      kind: "left",
      because: "it is a link",
      ...(link && link !== path ? { at: link } : {}),
    };
  }
  if (stat && !stat.isFile()) return { kind: "left", because: "it is not a file" };
  if (!stat) return { kind: "readable", settings: {}, file: undefined };
  const bytes = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { kind: "left", because: "it is not valid UTF-8" };
  }
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return { kind: "left", because: "it is not valid JSON" };
  }
  if (withoutSpacing(text) !== JSON.stringify(settings)) {
    const because = "it holds what JSON cannot give back unchanged (a large number, a key twice)";
    return { kind: "left", because };
  }
  return { kind: "readable", settings, file: { bytes, text, mode: stat.mode & 0o777 } };
}

/** The first link on the way from the folder of the agent to the file (the file itself too), if any. */
function linkOnTheWay(agentFolder: string, path: string): string | undefined {
  let at = agentFolder;
  for (const part of relative(agentFolder, path).split(sep)) {
    at = join(at, part);
    if (lstatOrNothing(at)?.isSymbolicLink()) return at;
  }
  return undefined;
}

const lstatOrNothing = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/**
 * The text without what lies between its values, each string spelled as JSON writes it (escapes are
 * spelling, not values): the same as what JSON writes, or values were lost.
 */
const withoutSpacing = (text: string) =>
  text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, (_, string?: string) =>
    string === undefined ? "" : JSON.stringify(JSON.parse(string)),
  );

type Written = { kind: "written"; copy: string | undefined } | { kind: "moved" };

/**
 * Writes the new text to a file of its own, made here and removed whatever happens, and puts it in place.
 * An old file is first moved aside in one rename: that moved file is the copy kept for the person, and it
 * is compared with what was read. A late write of the person is in what was moved, or lands after the
 * move: it is never overwritten. In the first case the file goes back to its place and the result is
 * `moved`; in the second the new file stays, the moved one stays as it was read, and the result is `moved`.
 */
export function writeHookFile(
  path: string,
  settings: unknown,
  file: SettingsFile | undefined,
  link: LinkFile = linkSync,
): Written {
  if (!file) mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.menisk-${randomUUID()}.tmp`;
  try {
    // Private while it is written: the settings may hold secrets, and the mode is given at the end.
    writeFileSync(temporary, render(settings, file?.text), { flag: "wx", mode: 0o600 });
    if (file) chmodSync(temporary, file.mode);
    const copy = file ? movedAside(path) : undefined;
    if (copy && file && !readFileSync(copy).equals(file.bytes)) {
      putBack(copy, path, link);
      return { kind: "moved" };
    }
    // Linking fails when a file has appeared at the place: it is the person's, and stays.
    try {
      placed(temporary, path, link);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        if (copy) putBack(copy, path, link);
        throw error;
      }
      return { kind: "moved" };
    }
    return { kind: "written", copy };
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * Deletes a file that is Menisk's own, and what Menisk left beside it: no copy is kept of what is Menisk's.
 * The file is moved aside in one rename and compared with what was read; one that differs goes back.
 * The copies that earlier installs made of it go too, and the folder of the file, when it is under the
 * folder of the agent and empty (what is not Menisk's in it keeps it).
 */
export function deleteHookFile(
  path: string,
  file: SettingsFile,
  agentFolder: string,
  link: LinkFile = linkSync,
): Written {
  const moved = movedAside(path);
  if (!readFileSync(moved).equals(file.bytes)) {
    putBack(moved, path, link);
    return { kind: "moved" };
  }
  rmSync(moved);
  const folder = dirname(path);
  const own = `${basename(path)}.menisk-`;
  for (const name of readdirSync(folder)) {
    if (name.startsWith(own)) rmSync(join(folder, name), { force: true });
  }
  if (folder !== agentFolder && readdirSync(folder).length === 0) rmdirSync(folder);
  return { kind: "written", copy: undefined };
}

/** The file, renamed to the name of its copy: one step, so no write can fall between a check and the move. */
function movedAside(path: string): string {
  const copy = `${path}.menisk-${stamp()}`;
  // A rename would replace a copy that is already there, and it is not ours to replace.
  if (lstatOrNothing(copy)) throw Object.assign(new Error("copy exists"), { code: "EEXIST" });
  renameSync(path, copy);
  return copy;
}

/** How a file gets a second name without replacing anything: a hard link, which a file system may not have. */
export type LinkFile = (existing: string, to: string) => void;

/**
 * `from` at `to`, and never over a file that is there (EEXIST). A file system without hard links (ReFS, FAT, some
 * network shares) says so with another error: the file is then copied, still refusing to replace.
 */
function placed(from: string, to: string, link: LinkFile) {
  try {
    link(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw error;
    copyFileSync(from, to, constants.COPYFILE_EXCL);
  }
}

/** Back to its place, unless a file has appeared there meanwhile: then both stay, nothing is lost. */
function putBack(copy: string, path: string, link: LinkFile) {
  try {
    placed(copy, path, link);
    rmSync(copy);
  } catch {
    // The moved file stays under the name of its copy.
  }
}

/** The layout the file already has: its indentation (or none), its line ends, its last newline. */
function render(settings: unknown, old: string | undefined): string {
  let text = JSON.stringify(settings, null, indentOf(old));
  if (old === undefined || /\n\s*$/.test(old)) text += "\n";
  return old?.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text;
}

function indentOf(text: string | undefined): string | number {
  if (text === undefined) return 2;
  const body = text.trim();
  if (body !== "{}" && !body.includes("\n")) return "";
  return text.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? 2;
}

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, "");

/** The copies that install and uninstall kept beside a hook file (not the files of a write in progress). */
export function copiesOf(path: string): string[] {
  const prefix = `${basename(path)}.menisk-`;
  const names = readdirSync(dirname(path), { withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.startsWith(prefix) && !entry.name.endsWith(".tmp"),
  );
  return names.map((entry) => join(dirname(path), entry.name)).sort();
}
