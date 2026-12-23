import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Digest } from "../domain/digest.ts";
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

/**
 * Factory of the digest of this machine: an HMAC-SHA-256 keyed by the file at `path`, so that a copy of a store alone
 * shows which values are equal and nothing that can be guessed from it. This is the one owner of the key: the first
 * digest asked for reads it, or makes it once for every process that asks at the same time. A key that cannot be read
 * is a `KeyError`, never a missing key. `read` is how the file is read, which a test replaces to make two processes meet.
 */
export function digestAt(path: string, read: KeyReader = readKey): Digest {
  let key: Buffer | undefined;
  return (value) => {
    key ??= keyAt(path, read);
    return new Bun.CryptoHasher("sha256", key).update(value).digest("hex").slice(0, DIGEST_DIGITS);
  };
}

function keyAt(path: string, read: KeyReader): Buffer {
  const key = readOrMake(path, read);
  if (key.length !== KEY_BYTES) {
    throw new KeyError(
      `${path} holds ${key.length} bytes, and a key is ${KEY_BYTES}: restore the file, or delete it so that a new key is made (the runs already stored of a command with a secret are then not found again)`,
    );
  }
  return key;
}

function readOrMake(path: string, read: KeyReader): Buffer {
  try {
    return read(path) ?? makeKey(path);
  } catch (error) {
    // Anything the file system did not say is a bug, and keeps its stack.
    if (!isFileSystemError(error)) throw error;
    throw new KeyError(
      `Menisk cannot read or make its key ${path} (${error.code}): let your user read and write it, or delete it so that a new key is made`,
    );
  }
}

function readKey(path: string): Buffer | undefined {
  try {
    return readFileSync(path);
  } catch (error) {
    if (isFileSystemError(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Whoever wins, every process reads the file that is there. */
function makeKey(path: string): Buffer {
  makePrivateFolderOf(path);
  writePrivateOnce(path, randomBytes(KEY_BYTES));
  return readFileSync(path);
}
