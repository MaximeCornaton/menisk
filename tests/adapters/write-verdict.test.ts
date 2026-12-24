import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verdictAt } from "../../src/adapters/database.ts";
import { system } from "../../src/adapters/system.ts";
import type { WriteVerdict } from "../../src/domain/write-verdict.ts";
import { unwritable } from "../denied.ts";

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  file = join(folder, "queue.db");
  writeFileSync(file, "");
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("what this system says of writing a path", () => {
  test("a free file, a free folder and a path that is not there say nothing", () => {
    for (const path of [file, folder, join(folder, "none"), join(folder, "none", "queue.db")])
      expect([path, system.writeVerdict(path)]).toEqual([path, "unknown"]);
  });

  test.each(["file", "folder"] as const)("a %s that cannot be written is refused", (kind) => {
    if (process.getuid?.() === 0) return;
    const path = kind === "file" ? file : folder;
    const restore = unwritable(path, kind);
    try {
      expect(system.writeVerdict(path)).toBe("refused");
      expect(verdictAt(system, file)).toBe("refused");
    } finally {
      restore();
    }
  });
});

test("the folder asked about is the one of the real file, where SQLite writes beside it", () => {
  const linked = join(folder, "linked");
  mkdirSync(linked);
  const link = join(linked, "queue.db");
  symlinkSync(file, link);
  const asked: string[] = [];
  const writeVerdict = (path: string): WriteVerdict => {
    asked.push(path);
    return "unknown";
  };
  verdictAt({ writeVerdict }, link);
  expect(asked).toEqual([realpathSync(folder), realpathSync(file)]);
});
