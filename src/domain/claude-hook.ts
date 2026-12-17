/** The one PreToolUse hook on Bash that Menisk asks of Claude Code, added to and taken from its settings. */

type Entry = Record<string, unknown>;

const isObject = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Claude Code ignores every exit code but 2, so `|| exit 1` turns any failure of the program
 * (an older one, a missing one) into a command that passes: work never stops because Menisk is broken.
 */
export const hookCommand = (home: string) => `${home}/.local/bin/menisk hook || exit 1`;

/** The hook waits at most this many seconds for the program. */
const HOOK_TIMEOUT = 2;

export const hookEntry = (command: string): Entry => ({
  type: "command",
  command,
  timeout: HOOK_TIMEOUT,
});

/** The entry as written now and in earlier forms: any folder, with or without `|| exit 1`. */
const OURS = /^(?:.*\/)?menisk hook(?: \|\| exit 1)?$/;
const isOurs = (hook: unknown): hook is Entry =>
  isObject(hook) &&
  hook.type === "command" &&
  typeof hook.command === "string" &&
  OURS.test(hook.command);

const same = (a: Entry, b: Entry) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);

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

const withGroups = (settings: Entry, hooks: Entry, groups: Entry[]): Settings => {
  const { PreToolUse: _, ...others } = hooks;
  const kept = groups.length > 0 ? { ...hooks, PreToolUse: groups } : others;
  const { hooks: __, ...rest } = settings;
  if (Object.keys(kept).length > 0) return { ...settings, hooks: kept };
  return rest;
};

export type Added = { status: "added" | "updated" | "already"; settings: Settings } | Unusable;

/**
 * Every other key, hook and the order of the settings stay. Our hook is added as a group of its
 * own after the others, or, when an earlier form of it is there, rewritten where it stands.
 */
export function addHook(settings: unknown, command: string): Added {
  const found = groupsOf(settings);
  if (!found || !isObject(settings)) return { status: "unusable" };
  const entry = hookEntry(command);
  let changed = false;
  let present = false;
  const groups = found.groups.map((group) => {
    if (!Array.isArray(group.hooks)) return group;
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
  const given = { ...found.hooks, PreToolUse: groups };
  return { status, settings: status === "already" ? settings : { ...settings, hooks: given } };
}

export type Removed = { status: "removed" | "absent"; settings: Settings } | Unusable;

/** Takes back every form of our hook, and the group or key that holds nothing else, never more. */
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
  return { status: "removed", settings: withGroups(settings, found.hooks, groups) };
}
