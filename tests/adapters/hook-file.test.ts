import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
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
import { join } from "node:path";
import { deleteHookFile, readHookFile, writeHookFile } from "../../src/adapters/hook-file.ts";

let root: string;
let folder: string;
let path: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-claude-"));
  folder = join(root, ".claude");
  path = join(folder, "settings.json");
});
afterEach(() => {
  if (readdirSync(root).includes(".claude")) chmodSync(folder, 0o755);
  rmSync(root, { recursive: true });
});

const files = () => readdirSync(folder).sort();
const claude = (text: string | Uint8Array) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, text);
};
const readThe = (text: string | Uint8Array) => {
  claude(text);
  return readHookFile(path);
};
function readable(text?: string | Uint8Array) {
  if (text !== undefined) claude(text);
  const found = readHookFile(path);
  if (found.kind !== "readable") throw new Error(`not readable: ${JSON.stringify(found)}`);
  return found;
}

test("without a .claude folder there is no Claude Code, and none is made", () => {
  expect(readHookFile(path)).toEqual({ kind: "no-agent" });
  expect(readdirSync(root)).toEqual([]);
});

test("a .claude folder without settings reads as empty settings", () => {
  mkdirSync(folder);
  expect(readHookFile(path)).toEqual({ kind: "readable", settings: {}, file: undefined });
});

describe("what is left alone, because it is not the person's plain settings file", () => {
  test("settings.json that is a folder is not called a link", () => {
    mkdirSync(path, { recursive: true });
    expect(readHookFile(path)).toEqual({ kind: "left", because: "it is not a file" });
  });

  test.each([
    ["Python json.dump", '{"a": "\\u00e9 \\ud83d\\ude00"}'],
    ["Go, HTML safe", '{"a": "\\u0026 \\u003c \\/ \\u001B"}'],
  ])("escapes are spelling, not values: %s", (_, text) => {
    expect(readThe(text).kind).toBe("readable");
  });

  test("a file that is not JSON", () => {
    claude('{ "hooks": ');
    expect(readHookFile(path)).toEqual({ kind: "left", because: "it is not valid JSON" });
  });

  test("a link to the file", () => {
    mkdirSync(folder);
    writeFileSync(join(root, "dotfiles.json"), "{}");
    symlinkSync(join(root, "dotfiles.json"), path);
    expect(readHookFile(path)).toEqual({ kind: "left", because: "it is a link" });
  });

  test("a link in place of the folder: its real place is what counts, not the last part", () => {
    mkdirSync(join(root, "dotfiles"));
    writeFileSync(join(root, "dotfiles", "settings.json"), "{}");
    symlinkSync(join(root, "dotfiles"), folder);
    expect(readHookFile(path)).toEqual({ kind: "left", because: "it is a link" });
  });

  test("bytes that are not UTF-8, or a byte order mark", () => {
    expect(readThe(new Uint8Array([123, 34, 97, 34, 58, 34, 255, 34, 125]))).toEqual({
      kind: "left",
      because: "it is not valid UTF-8",
    });
    claude(`﻿{"a":1}`);
    expect(readHookFile(path)).toMatchObject({ kind: "left" });
  });

  // Reading then writing must give back the same values in the same order, or nothing is written.
  test.each([
    ["a number too large for a double", '{"n": 12345678901234567890}'],
    ["a number written as 1.0", '{"n": 1.0}'],
    ["a key twice", '{"a": 1, "a": 2}'],
    ["number-like keys, which JSON reorders", '{"2": "b", "1": "a"}'],
  ])("%s", (_, text) => {
    expect(readThe(text)).toEqual({
      kind: "left",
      because: "it holds what JSON cannot give back unchanged (a large number, a key twice)",
    });
  });

  test("settings that JSON gives back as they are are read, whatever their spacing", () => {
    for (const text of [
      '{"a":"é \\" \\\\ \\n","b":[1,2.5,-300,true,null],"c":{}}',
      '{\r\n\t"a" : 1\r\n}\r\n',
    ]) {
      expect(readable(text).settings).toEqual(JSON.parse(text));
    }
  });
});

describe("writing", () => {
  test("saves the bytes that were read, keeps the indentation and the mode, leaves nothing else", () => {
    const before = '{\n    "model": "sonnet"\n}\n';
    claude(before);
    chmodSync(path, 0o640);
    const { file } = readable();
    const written = writeHookFile(path, { model: "sonnet", hooks: {} }, file);
    expect(written.kind === "written" && readFileSync(written.copy ?? "", "utf8")).toBe(before);
    expect(readFileSync(path, "utf8")).toBe('{\n    "model": "sonnet",\n    "hooks": {}\n}\n');
    // Windows has no permission bits to keep: its files say 666 or 444.
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o640);
    expect(files()).toHaveLength(2);
  });

  test.each([
    ["tabs", '{\n\t"a": 1\n}\n', '{\n\t"a": 1,\n\t"b": 2\n}\n'],
    ["CRLF line ends", '{\r\n  "a": 1\r\n}\r\n', '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n'],
    ["no last newline", '{\n  "a": 1\n}', '{\n  "a": 1,\n  "b": 2\n}'],
    ["one line", '{"a":1}', '{"a":1,"b":2}'],
  ])("the file's own style stays: %s", (_, before, after) => {
    const { file } = readable(before);
    writeHookFile(path, { a: 1, b: 2 }, file);
    expect(readFileSync(path, "utf8")).toBe(after);
  });

  test("a settings file made here is private and has no copy", () => {
    mkdirSync(folder);
    expect(writeHookFile(path, { a: 1 }, undefined)).toEqual({
      kind: "written",
      copy: undefined,
    });
    expect(readFileSync(path, "utf8")).toBe('{\n  "a": 1\n}\n');
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(files()).toEqual(["settings.json"]);
  });

  test("a file that someone else wrote since it was read is not replaced, and nothing is left", () => {
    const { file } = readable('{"mine": 1}');
    writeFileSync(path, '{"theirs": 2}');
    expect(writeHookFile(path, { mine: 1, hooks: {} }, file)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"theirs": 2}');
    expect(files()).toEqual(["settings.json"]);
  });

  test("a file that appeared since there was none is not replaced either", () => {
    mkdirSync(folder);
    const { file } = readable();
    writeFileSync(path, '{"theirs": 2}');
    expect(writeHookFile(path, { hooks: {} }, file)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"theirs": 2}');
    expect(files()).toEqual(["settings.json"]);
  });

  test("a write of the person's that lands just after the file is moved aside is never replaced, and the old file is kept", () => {
    const { file } = readable('{"mine": 1}');
    if (!file) throw new Error("no file");
    const bytes = file.bytes;
    const reading = { ...file };
    // The person's editor saves at the moment the moved file is compared with what was read.
    Object.defineProperty(reading, "bytes", {
      get() {
        writeFileSync(path, '{"theirs": 2}');
        return bytes;
      },
    });
    expect(writeHookFile(path, { mine: 1, hooks: {} }, reading)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"theirs": 2}');
    const kept = files().filter((name) => name.includes(".menisk-"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(folder, kept[0] ?? ""), "utf8")).toBe('{"mine": 1}');
  });

  test("a write that lands before the move is in what was moved: it goes back, whole", () => {
    const { file } = readable('{"mine": 1}');
    writeFileSync(path, '{"theirs": 2, "late": true}');
    expect(writeHookFile(path, { mine: 1, hooks: {} }, file)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"theirs": 2, "late": true}');
    expect(files()).toEqual(["settings.json"]);
  });

  test("a copy that cannot be made leaves the file and no temporary one", () => {
    const { file } = readable('{"mine": 1}');
    setSystemTime(new Date("2030-01-02T03:04:05.006Z"));
    try {
      const taken = `${path}.menisk-20300102030405006`;
      writeFileSync(taken, "kept");
      expect(() => writeHookFile(path, { mine: 2 }, file)).toThrow();
      expect(readFileSync(taken, "utf8")).toBe("kept");
      expect(readFileSync(path, "utf8")).toBe('{"mine": 1}');
      expect(files()).toEqual(["settings.json", "settings.json.menisk-20300102030405006"]);
    } finally {
      setSystemTime();
    }
  });

  test("each write has a temporary file of its own, and a failed one leaves none", () => {
    const { file } = readable('{"a": 1}');
    chmodSync(folder, 0o500);
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      expect(() => writeHookFile(path, { a: 2 }, file)).toThrow();
      expect(files()).toEqual(["settings.json"]);
    }
  });
});

describe("an agent whose file is in a folder of its own", () => {
  test("the agent is there when its folder is, whatever the folder of the file", () => {
    const own = join(folder, "hooks", "menisk.json");
    expect(readHookFile(own, folder)).toEqual({ kind: "no-agent" });
    mkdirSync(folder);
    expect(readHookFile(own, folder)).toEqual({ kind: "readable", settings: {}, file: undefined });
  });

  test("the folder of the file is made when the file is new, and not before", () => {
    mkdirSync(folder);
    const own = join(folder, "hooks", "menisk.json");
    expect(writeHookFile(own, { a: 1 }, undefined).kind).toBe("written");
    expect(JSON.parse(readFileSync(own, "utf8"))).toEqual({ a: 1 });
  });
});

describe("a folder between the folder of the agent and the file", () => {
  test("a link there is left alone, whatever is under it", () => {
    mkdirSync(folder);
    const real = join(root, "real-hooks");
    mkdirSync(real);
    symlinkSync(real, join(folder, "hooks"));
    expect(readHookFile(join(folder, "hooks", "menisk.json"), folder)).toEqual({
      kind: "left",
      because: "it is a link",
      at: join(folder, "hooks"),
    });
  });
});

describe("deleteHookFile", () => {
  const own = () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path, '{"version":1}');
    const found = readHookFile(path);
    if (found.kind !== "readable" || !found.file) throw new Error("not readable");
    return found.file;
  };

  test("deletes the file, the copies that earlier installs made of it, and keeps no copy of its own", () => {
    const file = own();
    writeFileSync(`${path}.menisk-20260101000000000`, "{}");
    expect(deleteHookFile(path, file, folder)).toEqual({ kind: "written", copy: undefined });
    expect(files()).toEqual([]);
  });

  test("its folder goes too when it is under the folder of the agent and empty, and not when it holds more", () => {
    const hooks = join(folder, "hooks");
    mkdirSync(hooks, { recursive: true });
    const inside = join(hooks, "menisk.json");
    writeFileSync(inside, '{"version":1}');
    const found = readHookFile(inside, folder);
    if (found.kind !== "readable" || !found.file) throw new Error("not readable");
    deleteHookFile(inside, found.file, folder);
    expect(files()).toEqual([]);

    mkdirSync(hooks);
    writeFileSync(inside, '{"version":1}');
    writeFileSync(join(hooks, "hers.json"), "{}");
    const again = readHookFile(inside, folder);
    if (again.kind !== "readable" || !again.file) throw new Error("not readable");
    deleteHookFile(inside, again.file, folder);
    expect(readdirSync(hooks)).toEqual(["hers.json"]);
  });

  test("a file that changed meanwhile goes back whole, and no copy is left", () => {
    const file = own();
    writeFileSync(path, '{"version":1,"mine":true}');
    expect(deleteHookFile(path, file, folder)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"version":1,"mine":true}');
    expect(files()).toEqual(["settings.json"]);
  });
});

// ReFS, FAT and some network shares have no hard links: every step that links must still leave a settings file.
describe("on a file system without hard links", () => {
  const refuse = () => {
    throw Object.assign(new Error("not supported"), { code: "EPERM" });
  };

  test("the new file is copied into place, and the old one is kept as a copy", () => {
    claude('{\n  "model": "sonnet"\n}\n');
    const { file } = readable();
    const written = writeHookFile(path, { model: "sonnet", hooks: {} }, file, refuse);
    expect(written.kind).toBe("written");
    expect(readFileSync(path, "utf8")).toBe('{\n  "model": "sonnet",\n  "hooks": {}\n}\n');
    expect(files()).toHaveLength(2);
  });

  test("a file that was written meanwhile is put back whole, and settings.json is never missing", () => {
    claude('{"a":1}');
    const { file } = readable();
    writeFileSync(path, '{"a":1,"mine":true}');
    expect(writeHookFile(path, { a: 2 }, file, refuse)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"a":1,"mine":true}');
    expect(files()).toEqual(["settings.json"]);
  });

  test("a file that appeared at the place is still not replaced", () => {
    claude('{"a":1}');
    const { file } = readable();
    // Moved aside by the write, then a file of the person's lands where it was: the copy must not overwrite it.
    const racing = (from: string, to: string) => {
      writeFileSync(to, '{"person":true}');
      refuse();
      throw new Error(`unreachable ${from}`);
    };
    expect(writeHookFile(path, { a: 2 }, file, racing)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"person":true}');
  });

  test("a deleted file that changed meanwhile goes back whole", () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path, '{"version":1}');
    const found = readHookFile(path);
    if (found.kind !== "readable" || !found.file) throw new Error("not readable");
    writeFileSync(path, '{"version":1,"mine":true}');
    expect(deleteHookFile(path, found.file, folder, refuse)).toEqual({ kind: "moved" });
    expect(readFileSync(path, "utf8")).toBe('{"version":1,"mine":true}');
    expect(files()).toEqual(["settings.json"]);
  });
});
