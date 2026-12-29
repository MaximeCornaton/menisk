import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findTranscripts, recordOf } from "../../src/adapters/claude-transcripts.ts";

/** A line of a transcript, with the usage as it is written (JSON text, so that 1e999 can be said). */
const line = (usage: string) =>
  `{"type":"assistant","timestamp":"2026-12-01T10:00:00Z","message":{"id":"m","model":"a-model","usage":${usage}}}`;

const tokensOf = (usage: string) => {
  const record = recordOf(line(usage));
  if (!record || !("call" in record)) throw new Error("no call");
  return record.call.tokens;
};

test("a consistent line is read as it says", () => {
  expect(
    tokensOf(
      `{"input_tokens":1,"cache_read_input_tokens":2,"cache_creation_input_tokens":7,"cache_creation":{"ephemeral_5m_input_tokens":3,"ephemeral_1h_input_tokens":4},"output_tokens":5}`,
    ),
  ).toEqual({ input: 1, cacheRead: 2, cacheWrite5m: 3, cacheWrite1h: 4, output: 5 });
});

describe("whatever a line says, every count of the call is whole and not negative", () => {
  test.each([
    [
      "a 1-hour write above the total",
      `{"cache_creation_input_tokens":3,"cache_creation":{"ephemeral_1h_input_tokens":9}}`,
    ],
    ["a negative total", `{"cache_creation_input_tokens":-5}`],
    [
      "a negative 1-hour write",
      `{"cache_creation_input_tokens":2,"cache_creation":{"ephemeral_1h_input_tokens":-9}}`,
    ],
    [
      "a negative input and output",
      `{"input_tokens":-1,"output_tokens":-2,"cache_read_input_tokens":-3}`,
    ],
    [
      "an infinite count",
      `{"input_tokens":1e999,"cache_creation_input_tokens":1e999,"output_tokens":-1e999}`,
    ],
    [
      "counts that are not numbers",
      `{"input_tokens":"3","cache_creation_input_tokens":null,"output_tokens":[]}`,
    ],
    ["a count that is not whole", `{"input_tokens":1.5,"output_tokens":1e300}`],
    ["no count at all", `{}`],
  ])("%s", (_, usage) => {
    for (const count of Object.values(tokensOf(usage))) {
      expect(Number.isSafeInteger(count)).toBe(true);
      expect(count).toBeGreaterThanOrEqual(0);
    }
  });

  test("a 1-hour write above the total leaves no 5-minute write", () => {
    const tokens = tokensOf(
      `{"cache_creation_input_tokens":3,"cache_creation":{"ephemeral_1h_input_tokens":9}}`,
    );
    expect([tokens.cacheWrite5m, tokens.cacheWrite1h]).toEqual([0, 9]);
  });
});

describe("the transcripts found under a folder", () => {
  /** Lays a project with one transcript, then what `lay` adds, and gives the names that are found. */
  const foundWith = (lay: (root: string) => void, unread = new Set<string>()): string[] => {
    const root = mkdtempSync(join(tmpdir(), "menisk-"));
    try {
      mkdirSync(join(root, "project"));
      writeFileSync(join(root, "project", "own.jsonl"), "");
      lay(root);
      return findTranscripts(root, unread).map(({ path }) => path.slice(root.length + 1));
    } finally {
      rmSync(root, { recursive: true });
    }
  };
  const OWN = join("project", "own.jsonl");

  test.each<[string, (root: string) => void, string[]]>([
    [
      "links to a folder above end, and find nothing twice",
      (root) => {
        for (const name of ["a", "b"]) symlinkSync(root, join(root, "project", name));
      },
      [OWN],
    ],
    [
      "a folder keeps its own name whatever the names of the links to it",
      (root) => {
        for (const name of "abcmyz-0_") symlinkSync(join(root, "project"), join(root, name));
      },
      [OWN],
    ],
    [
      "a folder named as a transcript is a folder",
      (root) => mkdirSync(join(root, "folder.jsonl")),
      [OWN],
    ],
    [
      "a link to nothing is passed over",
      (root) => symlinkSync(join(root, "nothing"), join(root, "lost")),
      [OWN],
    ],
    [
      "a link that goes through a file is passed over",
      (root) => symlinkSync(join(root, OWN, "x"), join(root, "through")),
      [OWN],
    ],
  ])("%s", (_, lay, names) => expect(foundWith(lay)).toEqual(names));

  test("a folder that a link leads to is followed, and read once whatever leads to it", () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "menisk-"));
    try {
      writeFileSync(join(elsewhere, "moved.jsonl"), "");
      const linked = (root: string) => {
        for (const name of ["second", join("project", "a")])
          symlinkSync(elsewhere, join(root, name));
      };
      expect(foundWith(linked)).toEqual([join("project", "a", "moved.jsonl"), OWN]);
    } finally {
      rmSync(elsewhere, { recursive: true });
    }
  });

  test.skipIf(process.getuid?.() === 0)("a sealed folder is told once, by its own name", () => {
    const root = mkdtempSync(join(tmpdir(), "menisk-"));
    const sealed = join(root, "sealed");
    const unread = new Set<string>();
    try {
      mkdirSync(sealed);
      for (const name of ["a", "z"]) symlinkSync(sealed, join(root, name));
      chmodSync(sealed, 0);
      expect(findTranscripts(root, unread)).toEqual([]);
      expect([...unread]).toEqual([`${sealed} cannot be read (EACCES)`]);
    } finally {
      chmodSync(sealed, 0o700);
      rmSync(root, { recursive: true });
    }
  });

  test("a link that goes round is passed over and told by its own path, once", () => {
    const unread = new Set<string>();
    const round = (root: string) => symlinkSync(join(root, "round"), join(root, "round.jsonl"));
    const loop = (root: string) => {
      round(root);
      symlinkSync(join(root, "round.jsonl"), join(root, "round"));
    };
    expect(foundWith(loop, unread)).toEqual([OWN]);
    expect([...unread].map((line) => line.replace(/^.*\//, "")).sort()).toEqual([
      "round cannot be read (ELOOP)",
      "round.jsonl cannot be read (ELOOP)",
    ]);
  });
});
