import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { parseJson } from "../domain/json.ts";
import { isFileSystemError } from "./file-system-error.ts";
import {
  besideNameOf,
  isWriteInProgress,
  linkIfAbsent,
  withTemporaryFile,
} from "./private-file.ts";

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

/** What the bytes of a hooks file say. */
interface Content {
  text: string;
  settings: unknown;
}

/** The settings the bytes of a hooks file hold, or why they hold none that Menisk reads. */
function parsed(bytes: Buffer): Content | { because: string } {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { because: "it is not valid UTF-8" };
  }
  try {
    return { text, settings: parseJson(text) };
  } catch {
    return { because: "it is not valid JSON" };
  }
}

/** Why Menisk does not write a file it can read; `at` is the link that is a folder on the way, when it is. */
interface Left {
  because: string;
  at?: string;
}

/** A link belongs to whoever keeps what it points to (a folder of dotfiles): never written through. */
function linkLeft(agentFolder: string, path: string): Left | undefined {
  const link = linkOnTheWay(agentFolder, path);
  if (!lstatOrNothing(agentFolder)?.isSymbolicLink() && !link) return undefined;
  return { because: "it is a link", ...(link && link !== path ? { at: link } : {}) };
}

/** Writing the settings back must give every value of the text. */
const lossLeft = ({ text, settings }: Content): Left | undefined =>
  withoutSpacing(text) === JSON.stringify(settings)
    ? undefined
    : { because: "it holds what JSON cannot give back unchanged (a large number, a key twice)" };

/** Why install leaves a file it can read, or one not opened yet, for install and for who says what it would do. */
const whyLeft = (agentFolder: string, path: string, content?: Content): Left | undefined =>
  linkLeft(agentFolder, path) ?? (content && lossLeft(content));

/**
 * What an agent reads in its hooks file, for who only looks at it; `left` is why install would not write it,
 * when it would not.
 */
type Seen =
  { kind: "no-agent" } | { kind: "unread" } | { kind: "settings"; settings: unknown; left?: Left };

/**
 * The settings as the agent reads them, links followed: a file kept in a folder of dotfiles is the
 * agent's all the same, though Menisk never writes through a link. No file yet is no setting yet.
 */
export function viewHookFile(path: string, agentFolder: string): Seen {
  try {
    if (!statSync(agentFolder, { throwIfNoEntry: false })) return { kind: "no-agent" };
    const stat = statSync(path, { throwIfNoEntry: false });
    const seen = (settings: unknown, left: Left | undefined): Seen => ({
      kind: "settings",
      settings,
      ...(left ? { left } : {}),
    });
    if (!stat) return seen({}, whyLeft(agentFolder, path));
    // Only a plain file is opened: reading a pipe would wait for its writer.
    if (!stat.isFile()) return { kind: "unread" };
    const read = parsed(readFileSync(path));
    if ("because" in read) return { kind: "unread" };
    return seen(read.settings, whyLeft(agentFolder, path, read));
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    return { kind: "unread" };
  }
}

/** The agent leaves its folder behind the first time it runs: without it, there is nobody to hook. */
export function readHookFile(path: string, agentFolder = dirname(path)): Found {
  const folder = lstatOrNothing(agentFolder);
  if (!folder) return { kind: "no-agent" };
  const stat = lstatOrNothing(path);
  // Before it is opened: what a link leads to is not read.
  const unopened = whyLeft(agentFolder, path);
  if (unopened) return { kind: "left", ...unopened };
  if (stat && !stat.isFile()) return { kind: "left", because: "it is not a file" };
  if (!stat) return { kind: "readable", settings: {}, file: undefined };
  const bytes = readFileSync(path);
  const read = parsed(bytes);
  if ("because" in read) return { kind: "left", because: read.because };
  const left = whyLeft(agentFolder, path, read);
  if (left) return { kind: "left", ...left };
  const { text, settings } = read;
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
    string === undefined ? "" : JSON.stringify(parseJson(string)),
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
): Written {
  if (!file) mkdirSync(dirname(path), { recursive: true });
  // Private while it is written: the settings may hold secrets, and the mode is given at the end.
  return withTemporaryFile(path, render(settings, file?.text), (temporary): Written => {
    if (file) chmodSync(temporary, file.mode);
    const copy = file ? movedAside(path) : undefined;
    if (copy && file && !readFileSync(copy).equals(file.bytes)) {
      putBack(copy, path);
      return { kind: "moved" };
    }
    // Linking fails when a file has appeared at the place: it is the person's, and stays.
    let linked: boolean;
    try {
      linked = linkIfAbsent(temporary, path);
    } catch (error) {
      if (copy) putBack(copy, path);
      throw error;
    }
    return linked ? { kind: "written", copy } : { kind: "moved" };
  });
}

/**
 * Deletes a file that is Menisk's own, and what Menisk left beside it: no copy is kept of what is Menisk's.
 * The file is moved aside in one rename and compared with what was read; one that differs goes back.
 * The copies that earlier installs made of it go too, and the folder of the file, when it is under the
 * folder of the agent and empty (what is not Menisk's in it keeps it).
 */
export function deleteHookFile(path: string, file: SettingsFile, agentFolder: string): Written {
  const moved = movedAside(path);
  if (!readFileSync(moved).equals(file.bytes)) {
    putBack(moved, path);
    return { kind: "moved" };
  }
  rmSync(moved);
  const folder = dirname(path);
  for (const left of leftBeside(path)) rmSync(left, { force: true });
  if (folder !== agentFolder && readdirSync(folder).length === 0) rmdirSync(folder);
  return { kind: "written", copy: undefined };
}

/** The file, renamed to the name of its copy: one step, so no write can fall between a check and the move. */
function movedAside(path: string): string {
  const copy = `${besideNameOf(path)}${stamp()}`;
  // A rename would replace a copy that is already there, and it is not ours to replace.
  if (lstatOrNothing(copy)) throw Object.assign(new Error("copy exists"), { code: "EEXIST" });
  renameSync(path, copy);
  return copy;
}

/** Back to its place, unless a file has appeared there meanwhile: then both stay, nothing is lost. */
function putBack(copy: string, path: string) {
  try {
    linkSync(copy, path);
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

/** The files Menisk left beside `path`: its copies, and what a write in progress or cut short has there. */
function leftBeside(path: string): string[] {
  const prefix = besideNameOf(basename(path));
  return readdirSync(dirname(path), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(prefix))
    .map((entry) => join(dirname(path), entry.name));
}

/** The copies that install and uninstall kept beside a hook file (not the files of a write in progress). */
export const copiesOf = (path: string): string[] =>
  leftBeside(path)
    .filter((left) => !isWriteInProgress(left))
    .sort();
