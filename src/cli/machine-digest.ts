import { digestAt, readingDigestAt } from "../adapters/hash.ts";
import type { KeyError } from "../adapters/key-error.ts";
import { meniskFile } from "./menisk-file.ts";

/** The file of Menisk's folder that holds the key of the digest of this machine: the one home of that path. */
const keyFile = () => meniskFile("digest.key");

/** The digest of `menisk run`, which makes the key when there is none. */
export const machineDigest = () => digestAt(keyFile());

/** The digest of what only looks in the history: it makes no key, and `damaged` says what a damaged one does. */
export const machineReadingDigest = (damaged: (error: KeyError) => void) =>
  readingDigestAt(keyFile(), damaged);
