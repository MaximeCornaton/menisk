import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHUNK } from "../../src/adapters/claude-transcripts.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { BATCH_ROWS, indexTranscripts, MOST_PASSES } from "../../src/app/index-transcripts.ts";
import { tokenReport } from "../../src/app/token-report.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { DAY } from "../../src/domain/units.ts";
import { inUsageAct, simulatedProcess, testActs } from "../support.ts";

let root: string;
let store: UsageStore;
const acts = testActs();
let session: string;
let subagent: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-"));
  store = new UsageStore(":memory:", simulatedProcess());
  mkdirSync(join(root, "project", "s1", "subagents"), { recursive: true });
  session = join(root, "project", "s1.jsonl");
  subagent = join(root, "project", "s1", "subagents", "agent-a1.jsonl");
});
afterEach(() => {
  store.close();
  rmSync(root, { recursive: true });
});

const answer = (id: string, output = 10, model = "claude-opus-5-5") =>
  `${JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-17T08:00:00.000Z",
    message: {
      id,
      model,
      usage: {
        input_tokens: 1,
        cache_read_input_tokens: 2,
        cache_creation_input_tokens: 7,
        cache_creation: { ephemeral_5m_input_tokens: 3, ephemeral_1h_input_tokens: 4 },
        output_tokens: output,
        speed: "standard",
      },
    },
  })}\n`;

const callsSince = () => inUsageAct(store, () => store.callsSince(0));
const ids = () =>
  callsSince()
    .map((call) => call.id)
    .sort();

describe("indexTranscripts", () => {
  test("reads the tokens of a call, once for an answer written on several lines", () => {
    writeFileSync(session, answer("m1") + answer("m1"));
    indexTranscripts(root, store, acts);
    expect(callsSince()).toEqual([
      {
        id: "m1",
        conversation: "s1",
        model: "claude-opus-5-5",
        fast: false,
        at: Date.parse("2026-12-17T08:00:00.000Z"),
        tokens: { input: 1, cacheRead: 2, cacheWrite5m: 3, cacheWrite1h: 4, output: 10 },
      },
    ]);
  });

  test("reads only what was added, and waits for the end of a line being written", () => {
    const half = answer("m2").slice(0, 80);
    writeFileSync(session, answer("m1") + half);
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1"]);
    appendFileSync(session, answer("m2").slice(80));
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1", "m2"]);
  });

  test("reads a rewritten transcript from its start", () => {
    writeFileSync(session, answer("m1") + answer("m2"));
    indexTranscripts(root, store, acts);
    writeFileSync(session, answer("m3"));
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1", "m2", "m3"]);
  });

  test("a rewritten transcript with no complete line yet is read from its start once it has one", () => {
    writeFileSync(session, answer("m1") + answer("m2"));
    indexTranscripts(root, store, acts);
    writeFileSync(session, answer("m3").slice(0, 80));
    indexTranscripts(root, store, acts);
    writeFileSync(session, answer("m3") + answer("m4") + answer("m5"));
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
  });

  test("ignores broken lines, other records and messages no model wrote", () => {
    writeFileSync(
      session,
      `{"usage" broken\n{"type":"user","usage":{}}\n${answer("m0", 1, "<synthetic>")}${answer("m1")}`,
    );
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1"]);
  });

  test("names a subagent by its task, under its session", () => {
    writeFileSync(session, `{"type":"ai-title","aiTitle":"Night work"}\n${answer("m1")}`);
    writeFileSync(subagent, answer("m2", 5000));
    writeFileSync(
      subagent.replace(".jsonl", ".meta.json"),
      JSON.stringify({ agentType: "red-team", description: "Break the plan" }),
    );
    indexTranscripts(root, store, acts);
    const labels = (split: "session" | "agent" | "type") =>
      tokenReport(store, acts, { since: 0, until: DAY }, split).groups.map((group) => group.label);
    expect(labels("session")).toEqual(["Night work"]);
    expect(labels("agent")).toEqual(["Break the plan", "Night work"]);
    expect(labels("type")).toEqual(["red-team", "main session"]);
  });
});

/** An index that counts its acts, and lets a test do something as one begins, inside its transaction. */
class WatchedStore extends UsageStore {
  acts = 0;
  atAct: (nth: number) => void = () => {};

  override act<T>(attempt: Attempt, work: () => T): T {
    return super.act(attempt, () => {
      this.atAct(++this.acts);
      return work();
    });
  }
}

/** The first act of a run reads where each transcript was left: the writes come after it. */
const FIRST_WRITE = 2;

describe("the batches of indexTranscripts", () => {
  let watched: WatchedStore;
  let paths: string[];
  beforeEach(() => {
    watched = new WatchedStore(":memory:", simulatedProcess());
    paths = ["t1", "t2", "t3"].map((name) => join(root, "project", `${name}.jsonl`));
  });
  afterEach(() => watched.close());

  const answers = (name: string, count: number) =>
    Array.from({ length: count }, (_, at) => answer(`${name}-${at}`)).join("");
  /** Each transcript holds more than half a batch: no two fit in one. */
  const writeLarge = () => {
    for (const [at, path] of paths.entries()) writeFileSync(path, answers(`${at}`, BATCH_ROWS / 2));
  };
  const written = () => inUsageAct(watched, () => watched.callsSince(0).length);
  /** The acts of one run of the index. */
  const run = () => {
    watched.acts = 0;
    indexTranscripts(root, watched, acts);
    return watched.acts;
  };

  test("many transcripts are written in one act, and none when nothing was added", () => {
    for (const path of paths) writeFileSync(path, answer(path));
    expect(run()).toBe(FIRST_WRITE);
    expect(run()).toBe(1);
    expect(written()).toBe(paths.length);
  });

  test("the small transcripts that follow a full batch share one act", () => {
    const [large = "", ...small] = paths;
    writeFileSync(large, answers("large", BATCH_ROWS));
    for (const path of small) writeFileSync(path, answer(path));
    expect(run()).toBe(FIRST_WRITE + 1);
  });

  test("a transcript larger than a chunk is written a chunk at a time, whole", () => {
    const filler = `${"x".repeat(CHUNK)}\n`;
    writeFileSync(session, answers("first", BATCH_ROWS) + filler + answers("second", BATCH_ROWS));
    expect(run()).toBe(FIRST_WRITE + 1);
    expect(written()).toBe(2 * BATCH_ROWS);
  });

  test("a chunk is read once the batch before it is written, so that a transcript is never held whole", () => {
    const filler = `${"x".repeat(CHUNK)}\n`;
    const full = answers("first", BATCH_ROWS);
    writeFileSync(session, full + filler + filler + answers("last", 1));
    // Cut while the first batch is written: a run that had read all of it before would write the last answer too.
    watched.atAct = (nth) => {
      if (nth === FIRST_WRITE) truncateSync(session, full.length);
    };
    run();
    watched.atAct = () => {};
    expect(written()).toBe(BATCH_ROWS);
  });

  test("an act writes no more than a batch holds, but a small transcript is never split", () => {
    writeLarge();
    expect(run()).toBe(1 + paths.length);
    writeFileSync(session, answers("large", BATCH_ROWS + 1));
    expect(run()).toBe(FIRST_WRITE);
  });

  test("a run stopped in the middle keeps the batches it wrote, and the next one goes on", () => {
    writeLarge();
    const stopped = new Error("stopped");
    watched.atAct = (nth) => {
      if (nth === FIRST_WRITE + 1) throw stopped;
    };
    expect(run).toThrow(stopped);
    watched.atAct = () => {};
    expect(written()).toBe(BATCH_ROWS / 2);
    expect(run()).toBe(FIRST_WRITE + 1);
    expect(written()).toBe((paths.length * BATCH_ROWS) / 2);
  });

  test("what was appended to a transcript another run has moved is read in the same run", () => {
    writeFileSync(session, answer("m1"));
    const afterFirst = statSync(session).size;
    appendFileSync(session, answer("m2"));
    // The other run read the first answer only, between the read of this one and its write.
    watched.atAct = (nth) => {
      if (nth === FIRST_WRITE) watched.saveNextRead(session, afterFirst);
    };
    run();
    watched.atAct = () => {};
    expect(inUsageAct(watched, () => watched.callsSince(0).map((call) => call.id))).toEqual(["m2"]);
  });

  test("a transcript moved at every pass is left to the next run", () => {
    writeFileSync(session, answer("m1"));
    watched.atAct = (nth) => {
      // Each pass reads the places, then writes: another run moves the transcript before each write.
      if (nth % FIRST_WRITE === 0) watched.saveNextRead(session, nth);
    };
    expect(run()).toBe(MOST_PASSES * FIRST_WRITE);
    expect(written()).toBe(0);
  });
});

describe("what indexTranscripts cannot read", () => {
  let watched: WatchedStore;
  let first: string;
  let later: string;
  beforeEach(() => {
    watched = new WatchedStore(":memory:", simulatedProcess());
    first = join(root, "project", "t1.jsonl");
    later = join(root, "project", "t2.jsonl");
    writeFileSync(first, answer("m1"));
    writeFileSync(later, answer("m2"));
  });
  afterEach(() => watched.close());

  const read = () => inUsageAct(watched, () => watched.callsSince(0).map((call) => call.id));
  /** Changes a transcript once it has been listed: the first act of a run comes after the listing. */
  const onceListed = (change: () => void) => {
    watched.atAct = (nth) => {
      if (nth === 1) change();
    };
  };

  test.skipIf(process.getuid?.() === 0)("a file without permission is passed over and told", () => {
    chmodSync(first, 0);
    expect(indexTranscripts(root, watched, acts)).toEqual([`${first} cannot be read (EACCES)`]);
    expect(read()).toEqual(["m2"]);
  });

  test("a folder in place of a file is passed over and told", () => {
    onceListed(() => {
      rmSync(first);
      mkdirSync(first);
    });
    expect(indexTranscripts(root, watched, acts)).toEqual([`${first} cannot be read (EISDIR)`]);
    watched.atAct = () => {};
    expect(read()).toEqual(["m2"]);
  });

  test("a file gone since it was listed is nothing to say", () => {
    onceListed(() => rmSync(first));
    expect(indexTranscripts(root, watched, acts)).toEqual([]);
    watched.atAct = () => {};
    expect(read()).toEqual(["m2"]);
  });

  test.skipIf(process.getuid?.() === 0)("what a later pass could read is not told", () => {
    chmodSync(first, 0);
    // Another run moves the other transcript, which brings a second pass, and the permission comes back.
    watched.atAct = (nth) => {
      if (nth !== FIRST_WRITE) return;
      watched.saveNextRead(later, 1);
      chmodSync(first, 0o600);
    };
    expect(indexTranscripts(root, watched, acts)).toEqual([]);
    watched.atAct = () => {};
    expect(read()).toContain("m1");
  });

  test("a subagent whose description leads nowhere is counted without it, and told if it goes round", () => {
    const meta = subagent.replace(".jsonl", ".meta.json");
    writeFileSync(subagent, answer("m3"));
    symlinkSync(meta, meta);
    expect(indexTranscripts(root, watched, acts)).toEqual([`${meta} cannot be read (ELOOP)`]);
    expect(read().sort()).toEqual(["m1", "m2"]);
    rmSync(meta);
    symlinkSync(join(root, "nothing"), meta);
    expect(indexTranscripts(root, watched, acts)).toEqual([]);
    expect(read().sort()).toEqual(["m1", "m2", "m3"]);
  });

  test.skipIf(process.getuid?.() === 0)(
    "a subagent whose description cannot be read is left for a later run",
    () => {
      const meta = subagent.replace(".jsonl", ".meta.json");
      writeFileSync(subagent, answer("m3"));
      writeFileSync(meta, "{}");
      chmodSync(meta, 0);
      expect(indexTranscripts(root, watched, acts)).toEqual([`${meta} cannot be read (EACCES)`]);
      expect(read().sort()).toEqual(["m1", "m2"]);
      chmodSync(meta, 0o600);
      expect(indexTranscripts(root, watched, acts)).toEqual([]);
      expect(read().sort()).toEqual(["m1", "m2", "m3"]);
    },
  );
});
