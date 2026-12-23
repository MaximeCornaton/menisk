import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Digest } from "../domain/digest.ts";
import { isFileSystemError } from "./file-system-error.ts";
import { writePrivateOnce } from "./private-file.ts";

/** Bytes of the key of a digest: one of another length is a damaged file, and a short key makes a digest guessable. */
export const KEY_BYTES = 32;
/** Hex digits of a digest: enough to tell values apart in one machine's history, too few to be of use alone. */
const DIGEST_DIGITS = 12;
/** The folder of Menisk's files is the person's alone. */
const FOLDER_MODE = 0o700;

/** The length of each part is in the hash: moving text from one part to the next changes it. */
export function hash(...parts: (string | Buffer)[]): string {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const part of parts) hasher.update(`${part.length}:`).update(part);
  return hasher.digest("hex");
}

/**
 * Factory of the digest of this machine: an HMAC-SHA-256 keyed by the file at `path`, so that a copy of a store alone
 * shows which values are equal and nothing that can be guessed from it. This is the one owner of the key: the first
 * digest asked for reads it, or makes it once for every process that asks at the same time. A key that cannot be read
 * is a failure, never a missing key.
 */
export function digestAt(path: string): Digest {
  let key: Buffer | undefined;
  return (value) => {
    key ??= keyAt(path);
    return new Bun.CryptoHasher("sha256", key).update(value).digest("hex").slice(0, DIGEST_DIGITS);
  };
}

function keyAt(path: string): Buffer {
  const key = readKey(path) ?? makeKey(path);
  if (key.length !== KEY_BYTES) {
    throw new Error(`${path} holds ${key.length} bytes, and a key is ${KEY_BYTES}`);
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

/** Whoever wins, every process reads the file that is there. */
function makeKey(path: string): Buffer {
  mkdirSync(dirname(path), { recursive: true, mode: FOLDER_MODE });
  writePrivateOnce(path, randomBytes(KEY_BYTES));
  return readFileSync(path);
}
