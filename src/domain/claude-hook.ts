/** The one PreToolUse hook on Bash that Menisk asks of Claude Code, added to and taken from its settings. */

type Entry = Record<string, unknown>;

const isObject = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Claude Code ignores every exit code but 2, so `|| exit 1` turns any failure of the program
 * (an older one, a missing one) into a command that passes: work never stops because Menisk is broken.
 * No path is written into the line: the shell reads $HOME, in quotes, whatever characters it holds.
 */
export const PROGRAM = '"$HOME/.local/bin/menisk"';
export const HOOK_COMMAND = `${PROGRAM} hook || exit 1`;

/** The hook waits at most this many seconds for the program. */
const HOOK_TIMEOUT = 2;

export const hookEntry = (): Entry => ({
  type: "command",
  command: HOOK_COMMAND,
  timeout: HOOK_TIMEOUT,
});

/**
 * What Menisk has written, and nothing else: the line above, and the older ones, which held the path of
 * the program as it was then (no space, no character a shell reads), with or without `|| exit 1`.
 * Any other line, even one that ends like ours, is the person's.
 */
const EARLIER = /^(?:[\w.@%+=:,~-]*\/)*menisk hook(?: \|\| exit 1)?$/;
const isOurs = (hook: unknown): hook is Entry =>
  isObject(hook) &&
  hook.type === "command" &&
  typeof hook.command === "string" &&
  (hook.command === HOOK_COMMAND || EARLIER.test(hook.command));

const same = (a: Entry, b: Entry) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);

/**
 * Claude Code reads a matcher in three cases, in this order: "*", "" or none is every tool; only letters,
 * digits, `_`, `-`, spaces, `,` and `|` is a list of exact names; anything else is a regular expression
 * that is not anchored.
 */
function coversBash(group: Entry): boolean {
  const { matcher } = group;
  if (matcher === undefined || matcher === "" || matcher === "*") return true;
  if (typeof matcher !== "string") return false;
  if (/^[\w\- ,|]+$/.test(matcher))
    return matcher.split(/[|,]/).some((name) => name.trim() === "Bash");
  try {
    return new RegExp(matcher).test("Bash");
  } catch {
    return false;
  }
}

export type Settings = Entry;
/** Settings that hold their hooks in a shape Claude Code does not write: they are left to their owner. */
export type Unusable = { status: "unusable" };

/** The groups of `hooks.PreToolUse`, none when it is absent; undefined when the shape is not Claude's. */
function groupsOf(settings: unknown): { hooks: Entry; groups: Entry[] } | undefined {
  if (!isObject(settings)) return undefined;
  const hooks = settings.hooks ?? {};
  if (!isObject(hooks)) return undefined;
  const groups = hooks.PreToolUse ?? [];
  const wellFormed = (group: unknown) =>
    isObject(group) && (group.hooks === undefined || Array.isArray(group.hooks));
  return Array.isArray(groups) && groups.every(wellFormed) ? { hooks, groups } : undefined;
}

export type Added =
  | {
      status: "added" | "updated" | "already";
      settings: Settings;
      /** The settings turn every hook off: ours is there and does not run. */
      hooksOff: boolean;
    }
  | Unusable;

/**
 * Every other key, hook and the order of the settings stay. Our hook is a group of its own after the
 * others, or, when an earlier form of it is there under a matcher that covers Bash, rewritten where it
 * stands. One under a matcher that does not cover Bash does nothing, so it does not count.
 */
export function addHook(settings: unknown): Added {
  const found = groupsOf(settings);
  if (!found || !isObject(settings)) return { status: "unusable" };
  const entry = hookEntry();
  let changed = false;
  let present = false;
  const groups = found.groups.map((group) => {
    if (!Array.isArray(group.hooks) || !coversBash(group)) return group;
    return {
      ...group,
      hooks: group.hooks.map((hook) => {
        if (!isOurs(hook)) return hook;
        present = true;
        if (same(hook, entry)) return hook;
        changed = true;
        return entry;
      }),
    };
  });
  if (!present) groups.push({ matcher: "Bash", hooks: [entry] });
  const status = !present ? "added" : changed ? "updated" : "already";
  const hooksOff = settings.disableAllHooks === true;
  if (status === "already") return { status, settings, hooksOff };
  return {
    status,
    settings: { ...settings, hooks: { ...found.hooks, PreToolUse: groups } },
    hooksOff,
  };
}

export type Removed = { status: "removed" | "absent"; settings: Settings } | Unusable;

/**
 * Takes back every form of our hook, and the group or key that holds nothing else once it is gone:
 * what install may have added, never what was there before. Without our hook, nothing changes.
 */
export function removeHook(settings: unknown): Removed {
  const found = groupsOf(settings);
  if (!found || !isObject(settings)) return { status: "unusable" };
  let removed = false;
  const groups = found.groups.flatMap((group) => {
    if (!Array.isArray(group.hooks) || !group.hooks.some(isOurs)) return [group];
    removed = true;
    const left = group.hooks.filter((hook) => !isOurs(hook));
    return left.length > 0 ? [{ ...group, hooks: left }] : [];
  });
  if (!removed) return { status: "absent", settings };
  const { PreToolUse: _, ...otherHooks } = found.hooks;
  const hooks = groups.length > 0 ? { ...found.hooks, PreToolUse: groups } : otherHooks;
  const { hooks: __, ...others } = settings;
  return {
    status: "removed",
    settings: Object.keys(hooks).length > 0 ? { ...settings, hooks } : others,
  };
}
