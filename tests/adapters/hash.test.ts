import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { digestAt, KEY_BYTES } from "../../src/adapters/hash.ts";
import { KeyError } from "../../src/adapters/key-error.ts";
import { writePrivateOnce } from "../../src/adapters/private-file.ts";

setDefaultTimeout(60_000);

const PERMISSIONS = 0o777;
const CREATORS = 16;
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
    expect(() => digestAt(path)("abc")).toThrow(`cannot read or make its key ${path}`);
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

  test("processes that start together on a fresh folder all read one key", async () => {
    const start = Date.now() + HEAD_START;
    const creators = Array.from({ length: CREATORS }, () =>
      Bun.spawn(["bun", join(import.meta.dir, "digest-of.ts"), path, "value", String(start)], {
        stdout: "pipe",
        stderr: "pipe",
      }),
    );
    const results = await Promise.all(
      creators.map(async (child) => ({
        digest: (await new Response(child.stdout).text()).trim(),
        errors: await new Response(child.stderr).text(),
        code: await child.exited,
      })),
    );
    expect(results.map(({ errors, code }) => [errors, code])).toEqual(results.map(() => ["", 0]));
    expect(new Set(results.map(({ digest }) => digest))).toEqual(
      new Set([digestAt(path)("value")]),
    );
    expect(readdirSync(dirname(path))).toEqual(["digest.key"]);
    expect(statSync(path).mode & PERMISSIONS).toBe(0o600);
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
