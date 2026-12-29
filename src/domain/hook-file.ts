/**
 * The one hook that Menisk asks of a coding agent, added to and taken from the JSON file where the agent
 * keeps its hooks. The files of the agents have one of two shapes; a shape says where our hook goes.
 * Nothing here names an agent.
 */

import { isList, isObject } from "./json.ts";

type Entry = Record<string, unknown>;

/**
 * No path is written into the line: the shell reads $HOME, in quotes, whatever characters it holds.
 * A failure of the program (a missing one, an older one, a crash) must look like a silent pass to every
 * agent, whichever way it reads an exit code: so the line always ends `|| exit 0`.
 */
export const PROGRAM = '"$HOME/.local/bin/menisk"';
const LINE = `${PROGRAM} hook || exit 0`;
/** The line of the versions before, which ended on `exit 1`. */
const PREVIOUS = `${PROGRAM} hook || exit 1`;

export interface HookShape {
  /** The event before a shell command, as the file names it. */
  event: string;
  /** Grouped: `{matcher, hooks: [entry]}` in the list of the event. Flat: the entry itself is in the list. */
  grouped: boolean;
  /** Grouped only: the name of the shell tool, written as the matcher and tested against the others. */
  tool: string;
  /** The key of an entry that holds the command line. */
  field: string;
  /** The command line of our hook. */
  line: string;
  /** What an entry of ours holds, besides the line. */
  entry: Entry;
  /** Keys a file of this agent needs on top, such as a version. */
  top?: Entry;
}

interface Described {
  event: string;
  /** Grouped only. */
  tool?: string;
  field: string;
  /** What an entry holds besides `type: "command"` and the line: its timeout, in its unit. */
  extra: Entry;
  top?: Entry;
}

const make = (grouped: boolean, { event, tool, field, extra, top }: Described): HookShape => {
  const line = LINE;
  const entry = { ...(grouped ? { type: "command" } : {}), [field]: line, ...extra };
  return { event, grouped, tool: tool ?? "", field, line, entry, ...(top ? { top } : {}) };
};
export const groupedShape = (description: Described) => make(true, description);
export const flatShape = (description: Described) => make(false, description);

/**
 * What Menisk has written, and nothing else: the line, and the older ones, which held the path of the
 * program as it was then (no space, no character a shell reads), with `|| exit 1` or with no end (every one of them is rewritten to the line when install runs).
 * Any other line, even one that ends like ours, is the person's.
 */
const EARLIER = /^(?:[\w.@%+=:,~-]*\/)*menisk hook(?: \|\| exit [01])?$/;
const isOurs = (shape: HookShape, hook: unknown): hook is Entry => {
  if (!isObject(hook) || (shape.grouped && hook.type !== "command")) return false;
  const line = hook[shape.field];
  return (
    typeof line === "string" && (line === shape.line || line === PREVIOUS || EARLIER.test(line))
  );
};

const same = (a: Entry, b: Entry) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);

/**
 * An agent reads a matcher in three cases, in this order: "*", "" or none is every tool; only letters,
 * digits, `_`, `-`, spaces, `,` and `|` is a list of exact names; anything else is a regular expression
 * that is not anchored.
 */
function covers(matcher: unknown, tool: string): boolean {
  if (matcher === undefined || matcher === "" || matcher === "*") return true;
  if (typeof matcher !== "string") return false;
  if (/^[\w\- ,|]+$/.test(matcher))
    return matcher.split(/[|,]/).some((name) => name.trim() === tool);
  try {
    return new RegExp(matcher).test(tool);
  } catch {
    return false;
  }
}

export type Settings = Entry;
/** Settings that hold their hooks in a shape the agent does not write: they are left to their owner. */
export type Unusable = { status: "unusable" };

/** The entries of the event, none when it is absent; undefined when the shape is not the agent's. */
function listOf(shape: HookShape, settings: unknown): { hooks: Entry; list: Entry[] } | undefined {
  if (!isObject(settings)) return undefined;
  const hooks = settings.hooks ?? {};
  if (!isObject(hooks)) return undefined;
  const list = hooks[shape.event] ?? [];
  if (!isList(list) || !list.every(isObject)) return undefined;
  // A group holds its hooks in a list, or in none yet.
  const holdsHooks = (item: Entry) => item.hooks === undefined || isList(item.hooks);
  return !shape.grouped || list.every(holdsHooks) ? { hooks, list } : undefined;
}

type Added =
  | {
      status: "added" | "updated" | "already";
      settings: Settings;
      /** A hook of ours that was there runs the program where the installer puts it (`PROGRAM`). */
      runsPlaced: boolean;
    }
  | Unusable;

/**
 * Every other key, hook and the order of the settings stay. Our hook is an entry of its own after the
 * others, or, when an earlier form of it is there under a matcher that covers the shell tool, rewritten
 * where it stands. One under a matcher that does not cover it does nothing, so it does not count.
 */
export function addHook(shape: HookShape, settings: unknown): Added {
  const found = listOf(shape, settings);
  if (!found || !isObject(settings)) return { status: "unusable" };
  const { entry } = shape;
  let changed = false;
  let present = false;
  let runsPlaced = false;
  const mend = (hook: unknown) => {
    if (!isOurs(shape, hook)) return hook;
    present = true;
    runsPlaced ||= String(hook[shape.field]).startsWith(PROGRAM);
    if (same(hook, entry)) return hook;
    changed = true;
    return entry;
  };
  const list = found.list.map((item) => {
    // A flat entry with a matcher (an agent may read it on the command) does not cover every command.
    if (!shape.grouped) return item.matcher === undefined ? mend(item) : item;
    if (!isList(item.hooks) || !covers(item.matcher, shape.tool)) return item;
    return { ...item, hooks: item.hooks.map(mend) };
  });
  if (!present) list.push(shape.grouped ? { matcher: shape.tool, hooks: [entry] } : entry);
  const status = !present ? "added" : changed ? "updated" : "already";
  if (status === "already") return { status, settings, runsPlaced };
  const missing = Object.fromEntries(
    Object.entries(shape.top ?? {}).filter(([key]) => !(key in settings)),
  );
  const base = Object.keys(settings).length === 0 ? missing : { ...settings, ...missing };
  return {
    status,
    runsPlaced,
    settings: { ...base, hooks: { ...found.hooks, [shape.event]: list } },
  };
}

type Removed = { status: "removed" | "absent"; settings: Settings } | Unusable;

/**
 * Takes back every form of our hook, and the entry or key that holds nothing else once it is gone:
 * what install may have added, never what was there before (the keys on top stay: a file of the person's
 * keeps them, and one made by install is deleted whole). Without our hook, nothing changes.
 */
export function removeHook(shape: HookShape, settings: unknown): Removed {
  const found = listOf(shape, settings);
  if (!found || !isObject(settings)) return { status: "unusable" };
  let removed = false;
  const list = found.list.flatMap((item) => {
    if (!shape.grouped) {
      if (!isOurs(shape, item)) return [item];
      removed = true;
      return [];
    }
    if (!isList(item.hooks) || !item.hooks.some((hook) => isOurs(shape, hook))) return [item];
    removed = true;
    const left = item.hooks.filter((hook) => !isOurs(shape, hook));
    return left.length > 0 ? [{ ...item, hooks: left }] : [];
  });
  if (!removed) return { status: "absent", settings };
  const { [shape.event]: _, ...otherEvents } = found.hooks;
  const hooks = list.length > 0 ? { ...found.hooks, [shape.event]: list } : otherEvents;
  const { hooks: __, ...others } = settings;
  const left = Object.keys(hooks).length > 0 ? { ...settings, hooks } : others;
  return { status: "removed", settings: left };
}

/** Nothing of the person's is in a file that is empty or holds only the keys install puts on top. */
export const holdsOnlyTop = (shape: HookShape, settings: Settings) =>
  Object.keys(settings).length === 0 || (shape.top !== undefined && same(settings, shape.top));
