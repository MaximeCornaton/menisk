import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Digest } from "../domain/digest.ts";
import { unusable } from "./connections.ts";
import { isFileSystemError } from "./file-system-error.ts";
import { KeyError } from "./key-error.ts";
import { makePrivateFolderOf, writePrivateOnce } from "./private-file.ts";

/** Bytes of the key of a digest: one of another length is a damaged file, and a short key makes a digest guessable. */
export const KEY_BYTES = 32;
/** Hex digits of a digest: enough to tell values apart in one machine's history, too few to be of use alone. */
const DIGEST_DIGITS = 12;

/** The length of each part is in the hash: moving text from one part to the next changes it. */
export function hash(...parts: (string | Buffer)[]): string {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const part of parts) hasher.update(`${part.length}:`).update(part);
  return hasher.digest("hex");
}

/** How the file of a key is read: undefined when there is none. */
type KeyReader = (path: string) => Buffer | undefined;

/** What stands for every value where there is no key to tell them apart: not hexadecimal, so no stored run holds it. */
const NO_KEY = "unkeyed";

/** A digest keyed by what `keyOf` gives, asked at the first value and once; `NO_KEY` where it gives none. */
function digestBy(keyOf: () => Buffer | undefined): Digest {
  let found: { key: Buffer | undefined } | undefined;
  return (value) => {
    found ??= { key: keyOf() };
    if (!found.key) return NO_KEY;
    const hmac = new Bun.CryptoHasher("sha256", found.key).update(value);
    return hmac.digest("hex").slice(0, DIGEST_DIGITS);
  };
}

/**
 * Factory of the digest of `menisk run`: an HMAC-SHA-256 keyed by the file at `path`, so that a copy of a store alone
 * shows which values are equal and nothing that can be guessed from it. The first value asked for reads the key, or
 * makes it, once for every process that asks at the same time. A key that cannot be read is a `KeyError`, never a
 * missing key; one that cannot be made is `Unsupported`, as the queue of the same folder. `read` is how the file is
 * read, which a test replaces to make two processes meet.
 */
export function digestAt(path: string, read: KeyReader = readKey): Digest {
  return digestBy(() => keyIn(path, read) ?? madeKey(path));
}

/**
 * Factory of the digest of a command that only looks for what was stored (the hook, `explain`): it never makes the
 * key, and with none every value is `NO_KEY`, which finds nothing. A damaged key is told to `damaged`, which throws or
 * lets the value be `NO_KEY` too.
 */
export function readingDigestAt(
  path: string,
  damaged: (error: KeyError) => void,
  read: KeyReader = readKey,
): Digest {
  return digestBy(() => {
    try {
      return keyIn(path, read);
    } catch (error) {
      if (!(error instanceof KeyError)) throw error;
      damaged(error);
      return undefined;
    }
  });
}

/** The one reader of the file of a key: what `read` gives of it, checked. */
function keyIn<Found extends Buffer | undefined>(
  path: string,
  read: (path: string) => Found,
): Found {
  let key: Found;
  try {
    key = read(path);
  } catch (error) {
    // Anything the file system did not say is a bug, and keeps its stack.
    if (!isFileSystemError(error)) throw error;
    throw new KeyError(
      `Menisk cannot read its key ${path} (${error.code}): let your user read and write it, or delete it so that a new key is made`,
    );
  }
  if (key !== undefined && key.length !== KEY_BYTES) {
    throw new KeyError(
      `${path} holds ${key.length} bytes, and a key is ${KEY_BYTES}: restore the file, or delete it so that a new key is made (the runs already stored of a command with a secret are then not found again)`,
    );
  }
  return key;
}

function readKey(path: string): Buffer | undefined {
  try {
    return readFileSync(path);
  } catch (error) {
    if (isFileSystemError(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Makes the key unless another did, and reads the one that is there: whoever wins, every process has the same. */
function madeKey(path: string): Buffer {
  try {
    makePrivateFolderOf(path);
    writePrivateOnce(path, randomBytes(KEY_BYTES));
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw unusable(error.code, error);
  }
  return keyIn(path, (made) => readFileSync(made));
}
