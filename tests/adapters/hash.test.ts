import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { digestAt, KEY_BYTES, readingDigestAt } from "../../src/adapters/hash.ts";
import { KeyError } from "../../src/adapters/key-error.ts";
import { Unsupported } from "../../src/adapters/no-answer.ts";
import { writePrivateOnce } from "../../src/adapters/private-file.ts";
import { NO_KEY } from "../../src/domain/digest.ts";

setDefaultTimeout(60_000);

const PERMISSIONS = 0o777;
const CREATORS = 16;
/** Meetings of the creators in one test: enough to see a reading that loses the race of a key being made. */
const ROUNDS = 200;
/** Time for every creator to start before they cross the line together. */
const HEAD_START = 2_000;

let home: string;
let path: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "menisk-digest-"));
  path = join(home, ".menisk", "digest.key");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("the digest of a machine", () => {
  test("is made of its key: one value gives one short text that is not the value, two values two texts", () => {
    const digest = digestAt(path);
    expect(digest("abc")).toMatch(/^[0-9a-f]{12}$/);
    expect(digest("abc")).toBe(digest("abc"));
    expect(digest("abc")).not.toBe(digest("abd"));
    expect(digestAt(path)("abc")).toBe(digest("abc"));
  });

  test("changes with the key: another machine does not read the digests of this one", () => {
    expect(digestAt(path)("abc")).not.toBe(digestAt(join(home, "other.key"))("abc"));
  });

  test("makes its key at the first digest, private, in a private folder, and never before", () => {
    const digest = digestAt(path);
    expect(() => statSync(path)).toThrow();
    digest("abc");
    expect(readFileSync(path).length).toBe(KEY_BYTES);
    expect(statSync(path).mode & PERMISSIONS).toBe(0o600);
    expect(statSync(dirname(path)).mode & PERMISSIONS).toBe(0o700);
    expect(readdirSync(dirname(path))).toEqual(["digest.key"]);
  });

  test.each([
    ["short", Buffer.alloc(KEY_BYTES - 1, 1)],
    ["empty", Buffer.alloc(0)],
    ["long", Buffer.alloc(KEY_BYTES + 1, 1)],
  ])("a key that is %s is an error, and is not replaced", (_, key) => {
    mkdirSync(dirname(path));
    writeFileSync(path, key);
    expect(() => digestAt(path)("abc")).toThrow("a key is 32");
    expect(readFileSync(path).equals(key)).toBe(true);
  });

  test("a key that is too short says where it is and what to do, for the person who reads it", () => {
    mkdirSync(dirname(path));
    writeFileSync(path, "short");
    expect(() => digestAt(path)("abc")).toThrow(KeyError);
    expect(() => digestAt(path)("abc")).toThrow(`${path} holds 5 bytes`);
    expect(() => digestAt(path)("abc")).toThrow("delete it so that a new key is made");
  });

  test("a key that cannot be read is a failure, not a missing key: nothing is made", () => {
    mkdirSync(path, { recursive: true });
    expect(() => digestAt(path)("abc")).toThrow(KeyError);
    expect(() => digestAt(path)("abc")).toThrow(`${path} cannot be read (`);
    expect(readdirSync(path)).toEqual([]);
  });

  test("an error the file system did not say is a bug, and stays itself", () => {
    const bug = new TypeError("not the file system");
    const read = () => {
      throw bug;
    };
    expect(() => digestAt(path, read)("abc")).toThrow(bug);
  });

  test("two processes that both found no key: the one that comes second reads the key of the first", () => {
    const first = digestAt(path)("abc");
    const bytes = readFileSync(path);
    // The reader that saw no file, as it does when the other process makes it a moment later.
    const second = digestAt(path, () => undefined)("abc");
    expect(second).toBe(first);
    expect(readFileSync(path).equals(bytes)).toBe(true);
    expect(readdirSync(dirname(path))).toEqual(["digest.key"]);
  });

  test("processes that start together on fresh folders all read one key in each", async () => {
    const start = Date.now() + HEAD_START;
    const creators = Array.from({ length: CREATORS }, () =>
      Bun.spawn(
        [
          "bun",
          join(import.meta.dir, "digest-of.ts"),
          home,
          "value",
          String(start),
          String(ROUNDS),
        ],
        { stdout: "pipe", stderr: "pipe" },
      ),
    );
    const results = await Promise.all(
      creators.map(async (child) => ({
        digests: (await new Response(child.stdout).text()).trim().split("\n"),
        errors: await new Response(child.stderr).text(),
        code: await child.exited,
      })),
    );
    expect(results.map(({ errors, code }) => [errors, code])).toEqual(results.map(() => ["", 0]));
    const keys = Array.from({ length: ROUNDS }, (_, round) =>
      join(home, String(round), "digest.key"),
    );
    const digests = keys.map((key) => digestAt(key)("value"));
    for (const result of results) expect(result.digests).toEqual(digests);
    for (const key of keys) {
      expect(readdirSync(dirname(key))).toEqual(["digest.key"]);
      expect(statSync(key).mode & PERMISSIONS).toBe(0o600);
    }
  });
});

const thrown = (error: KeyError) => {
  throw error;
};

describe("the digest of what only looks in the history", () => {
  test("is the digest of run, once there is a key", () => {
    const made = digestAt(path)("abc");
    expect(readingDigestAt(path, thrown)("abc")).toBe(made);
  });

  test("makes no key, and gives one stand-in that no digest can be", () => {
    const reading = readingDigestAt(path, thrown);
    expect([reading("abc"), reading("abd")]).toEqual([NO_KEY, NO_KEY]);
    expect(NO_KEY).not.toMatch(/^[0-9a-f]+$/);
    expect(readdirSync(home)).toEqual([]);
  });

  test("tells a damaged key once, and lets its caller go on with the stand-in", () => {
    mkdirSync(dirname(path));
    writeFileSync(path, "short");
    const told: KeyError[] = [];
    const reading = readingDigestAt(path, (error) => told.push(error));
    expect([reading("abc"), reading("abd")]).toEqual([NO_KEY, NO_KEY]);
    expect(told.map(({ message }) => message)).toEqual([expect.stringContaining("holds 5 bytes")]);
    expect(() => readingDigestAt(path, thrown)("abc")).toThrow(KeyError);
  });

  test("a key its user may not read is damaged, never missing", () => {
    digestAt(path)("abc");
    chmodSync(path, 0o000);
    const told: KeyError[] = [];
    expect(readingDigestAt(path, (error) => told.push(error))("abc")).toBe(NO_KEY);
    expect(told.map(({ message }) => message)).toEqual([
      expect.stringContaining(`${path} cannot be read (EACCES)`),
    ]);
  });
});

describe("a link where the key should be", () => {
  test.each([
    ["nowhere", () => join(home, "not-there"), "ENOENT"],
    ["round", () => path, "ELOOP"],
  ])("that leads %s is said, never taken for no key", (_, target, code) => {
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target(), path);
    expect(() => digestAt(path)("abc")).toThrow(`${path} cannot be read (${code})`);
    const told: KeyError[] = [];
    expect(readingDigestAt(path, (error) => told.push(error))("abc")).toBe(NO_KEY);
    expect(told).toHaveLength(1);
  });
});

describe("a key that cannot be made", () => {
  afterEach(() => chmodSync(home, 0o700));

  test("is what a queue that cannot be used is, said the same way", () => {
    chmodSync(home, 0o500);
    expect(() => digestAt(path)("abc")).toThrow(Unsupported);
    expect(() => digestAt(path)("abc")).toThrow(
      "the key that hides secrets cannot be used (EACCES)",
    );
  });
});

describe("a private file written once", () => {
  test("is whole where it appears, and the second writer leaves the first one's file as it is", () => {
    expect(writePrivateOnce(join(home, "file"), "first")).toBe(true);
    expect(writePrivateOnce(join(home, "file"), "second")).toBe(false);
    expect(readFileSync(join(home, "file"), "utf8")).toBe("first");
    expect(readdirSync(home)).toEqual(["file"]);
  });
});
