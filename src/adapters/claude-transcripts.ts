import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { Call } from "../domain/call.ts";
import { isObject, parseJson } from "../domain/json.ts";
import { cannotBeRead, endsNowhere, isFileSystemError } from "./file-system-error.ts";
import { NoAnswer } from "./no-answer.ts";

/** The only file that knows how Claude Code stores its transcripts. */

export interface Conversation {
  id: string;
  /** The session the conversation belongs to: itself, or the parent of a subagent. */
  session: string;
  kind: "session" | "subagent";
  /** The subagent's type and task; a session is named by its title records. */
  agentType: string;
  title: string;
}

/** The type Claude Code gives to a conversation that goes on apart from the main one, with its prompt. */
const FORK = "fork";

/**
 * Whether a person can write the definition of what holds this conversation: the file of a type of subagent. A main
 * conversation has none, nor a fork, nor a subagent whose type is not told.
 */
export const canBeDefined = ({ kind, agentType }: Conversation): boolean =>
  kind === "subagent" && agentType !== "" && agentType !== FORK;

export interface TranscriptFile {
  path: string;
  size: number;
  conversation: Conversation;
}

export type TranscriptRecord = { call: Omit<Call, "conversation"> } | { title: string };

/** Something Claude Code keeps that the system refuses to give, said in one line with its path. */
export class Unread extends NoAnswer {
  /** It has left since it was listed: there is nothing to say of it. */
  readonly gone: boolean;

  constructor(path: string, error: Error & { code: string }) {
    super(cannotBeRead(path, error), { cause: error });
    this.gone = endsNowhere(error);
  }
}

/**
 * What `read` gives, or nothing for what cannot be read, so that it is passed over and the rest goes on: `unread` is
 * told of it, but for what is gone.
 */
export function unlessUnread<T>(unread: Set<string>, read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof Unread)) throw error;
    if (!error.gone) unread.add(error.message);
    return undefined;
  }
}

/** One call of the file system on what Claude Code keeps: what it refuses is `Unread`. */
function fromDisk<T>(path: string, call: () => T): T {
  try {
    return call();
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw new Unread(path, error);
  }
}

/**
 * The same for what may not be there: nothing when it is not. Never asked first, as a refusal would read as absent. A
 * link that leads nowhere is not there either, unlike for `readIfThere`: a subagent is counted without its description.
 */
function ifThere<T>(path: string, call: () => T): T | undefined {
  try {
    return fromDisk(path, call);
  } catch (error) {
    if (error instanceof Unread && error.gone) return undefined;
    throw error;
  }
}

/** Whether a link leads to a folder; one that leads nowhere does not, and one that goes round is refused. */
const leadsToFolder = (link: string): boolean =>
  ifThere(link, () => statSync(link).isDirectory()) ?? false;

/** What tells a folder from any other, whatever name leads to it. Told of one that is sealed too. */
function identityOf(folder: string): string {
  const { dev, ino } = fromDisk(folder, () => statSync(folder, { bigint: true }));
  return `${dev}:${ino}`;
}

/**
 * The names, from `root`, of every transcript under it, links followed. Each folder is walked once, since links to
 * folders above lead to one another without end, and by its own name before that of a link: the name tells the session
 * of a subagent. Walked folder by folder: a recursive `readdir` of Bun names its root in every refusal, never the
 * folder that refused.
 */
function transcriptNames(root: string, unread: Set<string>): string[] {
  const names: string[] = [];
  const walked = new Set<string>();
  const folders = [""];
  const links: string[] = [];
  // The links in their order, not in that of the disk: the same tree gives the same names.
  const next = () => folders.pop() ?? links.sort().shift();
  for (let within = next(); within !== undefined; within = next()) {
    const folder = join(root, within);
    const entries = unlessUnread(unread, () => {
      const identity = identityOf(folder);
      if (walked.has(identity)) return [];
      walked.add(identity);
      return fromDisk(folder, () => readdirSync(folder, { withFileTypes: true }));
    });
    for (const entry of entries ?? []) {
      const name = join(within, entry.name);
      const path = join(root, name);
      if (entry.isDirectory()) folders.push(name);
      else if (entry.isSymbolicLink() && unlessUnread(unread, () => leadsToFolder(path)))
        links.push(name);
      else if (name.endsWith(".jsonl")) names.push(name);
    }
  }
  return names;
}

/** Every transcript under a Claude Code `projects` folder that can be read, in a stable order. */
export function findTranscripts(root: string, unread: Set<string>): TranscriptFile[] {
  return transcriptNames(root, unread)
    .sort()
    .flatMap((name) => {
      const path = join(root, name);
      const found = unlessUnread(unread, () => {
        const { size } = fromDisk(path, () => statSync(path));
        return { path, size, conversation: conversationOf(name, path) };
      });
      return found ?? [];
    });
}

function conversationOf(name: string, path: string): Conversation {
  const id = basename(name, ".jsonl");
  const session = name.match(/([^/]+)\/subagents\//)?.[1];
  if (!session) return { id, session: id, kind: "session", agentType: "", title: "" };
  const meta = subagentMeta(path.replace(/\.jsonl$/, ".meta.json"));
  return { id, session, kind: "subagent", agentType: meta.agentType, title: meta.description };
}

function subagentMeta(path: string): { agentType: string; description: string } {
  const written = ifThere(path, () => readFileSync(path, "utf8"));
  const meta = written === undefined ? undefined : parse(written);
  return { agentType: text(meta?.agentType), description: text(meta?.description) };
}

/** How much of a transcript is read at once, more when one line is longer. */
export const CHUNK = 8 * 1024 * 1024;
const NEWLINE = 10;

/** The records of a run of complete lines, and where the read after them starts. */
export interface Slice {
  records: TranscriptRecord[];
  next: number;
}

/**
 * Reads the complete lines after `from`, a chunk at a time so that a large transcript is never held whole. A line still
 * being written is left for a later read. There is always one slice, empty when no line was complete.
 */
export function* transcriptSlices(path: string, from: number): Generator<Slice, void> {
  const file = fromDisk(path, () => openSync(path, "r"));
  try {
    let next = from;
    let size = CHUNK;
    while (true) {
      const buffer = Buffer.allocUnsafe(size);
      const read = fromDisk(path, () => readSync(file, buffer, 0, size, next));
      const end = buffer.subarray(0, read).lastIndexOf(NEWLINE) + 1;
      if (end === 0) {
        if (read < size) break;
        size *= 2; // one line longer than the chunk
        continue;
      }
      const records = buffer
        .toString("utf8", 0, end)
        .split("\n")
        .flatMap((line) => recordOf(line) ?? []);
      next += end;
      size = CHUNK;
      yield { records, next };
    }
    if (next === from) yield { records: [], next };
  } finally {
    closeSync(file);
  }
}

/** The call or the title a transcript line holds, if any. */
export function recordOf(line: string): TranscriptRecord | undefined {
  // Most lines are neither, and some weigh megabytes: they are dismissed before being parsed.
  if (!line.includes('"usage"') && !line.includes('"aiTitle"')) return undefined;
  const entry = parse(line);
  if (entry?.type === "ai-title") return { title: text(entry.aiTitle) };
  if (entry?.type !== "assistant") return undefined;
  const message = object(entry.message);
  const usage = object(message?.usage);
  const id = text(message?.id);
  const model = text(message?.model);
  const at = Date.parse(text(entry.timestamp));
  // "<synthetic>" is a message Claude Code wrote itself: no call was made.
  if (!usage || !id || model === "<synthetic>" || Number.isNaN(at)) return undefined;
  const written = object(usage.cache_creation);
  const writtenTotal = count(usage.cache_creation_input_tokens);
  const written1h = count(written?.ephemeral_1h_input_tokens);
  return {
    call: {
      id,
      model,
      fast: usage.speed === "fast",
      at,
      tokens: {
        input: count(usage.input_tokens),
        cacheRead: count(usage.cache_read_input_tokens),
        cacheWrite5m: count(writtenTotal - written1h),
        cacheWrite1h: written1h,
        output: count(usage.output_tokens),
      },
    },
  };
}

type Json = Record<string, unknown>;

function parse(source: string): Json | undefined {
  try {
    return object(parseJson(source));
  } catch {
    return undefined;
  }
}
const object = (value: unknown): Json | undefined => (isObject(value) ? value : undefined);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
/**
 * Every count of a call is built here: a number of tokens is a whole one, never negative, whatever a line says. The
 * index takes no other, and one it refused would stop every run.
 */
const count = (value: unknown): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
