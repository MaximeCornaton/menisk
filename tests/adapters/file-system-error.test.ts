import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isFileSystemError, readIfThere } from "../../src/adapters/file-system-error.ts";

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-read-"));
  path = join(folder, "file");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** What a reading gave or met, and how many readings it took. */
function reading(beforeReading: (count: number) => void = () => {}) {
  let count = 0;
  const read = (file: string) => {
    count++;
    beforeReading(count);
    return readFileSync(file, "utf8");
  };
  let answer: { content: string | undefined } | { code: string };
  try {
    answer = { content: readIfThere(path, read) };
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    answer = { code: error.code };
  }
  return { ...answer, count };
}

describe("a file that may not be there", () => {
  test("is read once when it is there", () => {
    writeFileSync(path, "held");
    expect(reading()).toEqual({ content: "held", count: 1 });
  });

  test.each([
    ["nothing lies at its path", () => {}],
    ["a file stands where its folder should", () => (path = join(path, "below"))],
  ])("is not there when %s", (_, arrange) => {
    writeFileSync(path, "held");
    rmSync(path);
    arrange();
    expect(reading()).toEqual({ content: undefined, count: 1 });
  });

  test("that appears after the first reading is read by the second", () => {
    // Made once the first reading has found nothing, before what lies there is looked at.
    const read = (file: string) => {
      try {
        return readFileSync(file, "utf8");
      } catch (error) {
        writeFileSync(file, "held");
        throw error;
      }
    };
    expect(readIfThere(path, read)).toBe("held");
  });

  test("that is a link leading nowhere gives the error of the second reading", () => {
    symlinkSync(join(folder, "not-there"), path);
    expect(reading()).toEqual({ code: "ENOENT", count: 2 });
  });

  test("that is a link going round gives the error of the second reading", () => {
    symlinkSync(path, path);
    expect(reading()).toEqual({ code: "ELOOP", count: 2 });
  });

  test("that meets another kind of error is not read again", () => {
    mkdirSync(path);
    expect(reading()).toEqual({ code: "EISDIR", count: 1 });
  });
});
