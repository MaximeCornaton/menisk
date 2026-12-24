import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makePrivateFolderOf } from "../../src/adapters/private-file.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-private-"));
});
afterEach(() => rmSync(root, { recursive: true }));

/** A folder as a person makes one by hand, whatever the umask of the run. */
function handMade(name: string, mode: number): string {
  const folder = join(root, name);
  mkdirSync(folder);
  chmodSync(folder, mode);
  return folder;
}
const modeOf = (path: string) => statSync(path).mode & 0o7777;
const openIn = (folder: string) => makePrivateFolderOf(join(folder, "queue.db"));

describe("the folder that holds a private file", () => {
  test("is closed to others when it was there already", () => {
    const folder = handMade("own", 0o755);
    openIn(folder);
    expect(modeOf(folder)).toBe(0o700);
  });

  test("gets no right its owner had taken back", () => {
    const folder = handMade("own", 0o555);
    openIn(folder);
    expect(modeOf(folder)).toBe(0o500);
    chmodSync(folder, 0o700);
  });

  test("is left as it is behind a link: the person chose where it leads", () => {
    const chosen = handMade("chosen", 0o755);
    symlinkSync(chosen, join(root, "link"));
    openIn(join(root, "link"));
    expect(modeOf(chosen)).toBe(0o755);
  });

  // The one way to refuse a change of mode to the owner of a folder that needs no other user.
  test.skipIf(process.platform !== "darwin")("that refuses a new mode stops nothing", () => {
    const folder = handMade("locked", 0o755);
    Bun.spawnSync(["chflags", "uchg", folder]);
    try {
      expect(() => openIn(folder)).not.toThrow();
      expect(modeOf(folder)).toBe(0o755);
    } finally {
      Bun.spawnSync(["chflags", "nouchg", folder]);
    }
  });
});
