import type { Digest } from "./digest.ts";

/** A variable the shell reads from the line: `NAME=value`, the name in capitals, at the start of a word or glued behind a `=`. */
const ASSIGNED_VALUE = /(?<=^|[ =])([A-Z_][A-Z0-9_]*=)(\S+)/g;
/** The user and password of an address: `scheme://user:password@host`. */
const URL_USERINFO = /([a-z][a-z0-9+.-]*:\/\/)([^\s/?#@]+)@/g;
/** A `NAME=value` word taken apart: the name with its `=` (or `+=`), and the value. */
const ASSIGNMENT_PARTS = /^([^=]+=)([\s\S]*)$/;
/** Marks what stands for a value that is not kept. */
const MARK = "#";

const standIn = (value: string, digest: Digest): string => `${MARK}${digest(value)}`;

/**
 * What a text keeps of a command line that may hold a secret: every value given to an uppercase variable and the
 * user and password of an address are replaced by a digest, which tells equal values apart and gives nothing back. The
 * digest is asked for only when there is a value to hide.
 * Pure rule: the only home of what is hidden of a line.
 */
export function redact(text: string, digest: Digest): string {
  return text
    .replace(ASSIGNED_VALUE, (_, name: string, value: string) => `${name}${standIn(value, digest)}`)
    .replace(
      URL_USERINFO,
      (_, scheme: string, userinfo: string) => `${scheme}${standIn(userinfo, digest)}@`,
    );
}

/** A word that a wrapper gave the command as a variable, taken apart by its own parse: the name may be in any case. */
export function redactAssignment(word: string, digest: Digest): string {
  const parts = ASSIGNMENT_PARTS.exec(word);
  if (!parts?.[1] || !parts[2]) return word;
  return `${parts[1]}${standIn(parts[2], digest)}`;
}
