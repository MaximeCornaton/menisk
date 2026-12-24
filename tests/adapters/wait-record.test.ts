import { afterEach, beforeEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileWaitRecord } from "../../src/adapters/wait-record.ts";
import { ACT_WAITS } from "../../src/domain/acts.ts";
import { decodeLine, type HistogramLine, RECORD_FILE_BYTES } from "../../src/domain/wait-record.ts";
import { unremovable } from "../denied.ts";
import { POSIX_MODES } from "../platform.ts";

setDefaultTimeout(60_000);

let home: string;
let folder: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "menisk-record-"));
  folder = join(home, "waits-1");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const line = (over: Partial<HistogramLine> = {}): HistogramLine => ({
  act: "start",
  day: 20800,
  budget: 60_000,
  served: { 1: 1 },
  gaveUp: 0,
  ...over,
});
const add = (...lines: HistogramLine[]) => fileWaitRecord(folder).add(lines);
const listed = () => readdirSync(folder).sort();
const readLines = (name: string) =>
  readFileSync(join(folder, name), "utf8").split("\n").filter(Boolean);
const mode = (path: string) => statSync(path).mode & 0o777;

describe("an append", () => {
  test("lands in the file of its day and act, and appends to what is there", () => {
    add(line());
    expect(listed()).toEqual(["20800.start.jsonl"]);
    const first = readFileSync(join(folder, "20800.start.jsonl"), "utf8");
    add(line({ served: { 2: 1 } }));
    expect(readFileSync(join(folder, "20800.start.jsonl"), "utf8").startsWith(first)).toBe(true);
    expect(readLines("20800.start.jsonl")).toHaveLength(2);
  });

  test.skipIf(!POSIX_MODES)("makes a private folder and a private file", () => {
    add(line());
    expect([mode(folder), mode(join(folder, "20800.start.jsonl"))]).toEqual([0o700, 0o600]);
  });

  test("a full file takes no line, and the file of another act still does", () => {
    add(line());
    const full = join(folder, "20800.start.jsonl");
    truncateSync(full, RECORD_FILE_BYTES);
    add(line(), line({ act: "end" }));
    expect(statSync(full).size).toBe(RECORD_FILE_BYTES);
    expect(readLines("20800.end.jsonl")).toHaveLength(1);
  });

  test("with no folder of Menisk, creates nothing and throws nothing", () => {
    folder = join(home, "absent", "waits-1");
    expect(() => add(line())).not.toThrow();
    expect(existsSync(join(home, "absent"))).toBe(false);
  });

  test("after a failure the next one writes, and nothing is ever printed", () => {
    const said = [spyOn(console, "log"), spyOn(console, "error"), spyOn(process.stderr, "write")];
    // One record, as a process keeps it: a failure must not stop it from writing later.
    const record = fileWaitRecord(folder);
    writeFileSync(folder, "in the way");
    expect(() => record.add([line()])).not.toThrow();
    rmSync(folder);
    record.add([line()]);
    expect(readLines("20800.start.jsonl")).toHaveLength(1);
    for (const spy of said) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  test("of eight processes at once, no line is lost or torn", async () => {
    const ADAPTER = join(import.meta.dir, "..", "..", "src", "adapters", "wait-record.ts");
    const writer = (child: number) => `
      const { fileWaitRecord } = await import(${JSON.stringify(ADAPTER)});
      const record = fileWaitRecord(${JSON.stringify(folder)});
      for (let i = 0; i < 500; i++)
        record.add([{ act: "start", day: 20800, budget: ${child} * 1000 + i, served: { 1: 1 }, gaveUp: 0 }]);
    `;
    await Promise.all(
      Array.from(
        { length: 8 },
        (_, child) =>
          Bun.spawn([process.execPath, "-e", writer(child)], { stderr: "inherit" }).exited,
      ),
    );
    const read = readLines("20800.start.jsonl").map((text) => decodeLine(text, ACT_WAITS));
    expect(read.filter((one) => one !== undefined)).toHaveLength(4000);
    expect(new Set(read.map((one) => one?.budget)).size).toBe(4000);
  });
});

describe("each step fails alone", () => {
  test("a file that cannot be written loses its own lines, and stops neither the others nor the prune", () => {
    mkdirSync(folder);
    // Six days, so that the line makes the seven the record holds.
    const old = Array.from({ length: 6 }, (_, at) => `${20794 + at}.pass.jsonl`);
    for (const name of old) writeFileSync(join(folder, name), "");
    add(line());
    chmodSync(join(folder, "20800.start.jsonl"), 0o400);
    writeFileSync(join(folder, "20792.pass.jsonl"), "");
    expect(() => add(line(), line({ act: "end" }))).not.toThrow();
    expect(readLines("20800.start.jsonl")).toHaveLength(1);
    expect(readLines("20800.end.jsonl")).toHaveLength(1);
    expect(existsSync(join(folder, "20792.pass.jsonl"))).toBe(false);
  });

  test("a folder that cannot be listed takes its lines all the same, and nothing is thrown", () => {
    mkdirSync(folder, { mode: 0o300 });
    try {
      expect(() => add(line())).not.toThrow();
    } finally {
      chmodSync(folder, 0o700);
    }
    expect(readLines("20800.start.jsonl")).toHaveLength(1);
  });
});

describe("the prune", () => {
  const days = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, at) => `${from + at}.start.jsonl`);
  const seed = (...names: string[]) => {
    mkdirSync(folder, { recursive: true });
    for (const name of names) writeFileSync(join(folder, name), "");
  };

  test("comes after the append, so that exactly seven days remain", () => {
    seed(...days(20800, 20806));
    add(line({ day: 20807 }));
    expect(listed()).toEqual(days(20801, 20807));
  });

  test("goes on past a file it cannot remove, after the append", () => {
    seed("20791.start.jsonl", "notes.txt", ...days(20792, 20797));
    mkdirSync(join(folder, "20790.start.jsonl"));
    add(line({ day: 20800 }));
    expect(listed()).toEqual([
      "20790.start.jsonl",
      ...days(20792, 20797),
      "20800.start.jsonl",
      "notes.txt",
    ]);
  });

  test("a file dated far ahead holds one of the seven days and takes no other", () => {
    seed(...days(20794, 20799), "20900.start.jsonl");
    add(line());
    expect(listed()).toEqual([...days(20795, 20800), "20900.start.jsonl"]);
  });

  test("removes the folders of older versions, past one it cannot remove", () => {
    const made = (name: string) => {
      mkdirSync(join(home, name, "kept"), { recursive: true });
      writeFileSync(join(home, name, "kept", "file"), "");
      return join(home, name);
    };
    const locked = made("waits-0");
    const old = made("waits-00");
    const newer = made("waits-2");
    const other = made("waits-x");
    writeFileSync(join(home, "waits-000"), "a file, not a folder");
    const restore = unremovable(join(locked, "kept"));
    try {
      add(line());
      expect([locked, old, newer, other].map((path) => existsSync(path))).toEqual([
        true,
        false,
        true,
        true,
      ]);
      expect(existsSync(join(home, "waits-000"))).toBe(true);
    } finally {
      restore();
    }
  });
});
