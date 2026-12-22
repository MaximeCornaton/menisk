import { Database } from "bun:sqlite";
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  absence,
  fileIdOf,
  idOf,
  isBusy,
  type Making,
  openDatabase,
  probeName,
  readDatabase,
  readRepairing,
  type Schema,
} from "../../src/adapters/database.ts";
import { NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { TIMED_WAITS } from "../support.ts";
import { unwritable } from "../unwritable.ts";

setDefaultTimeout(60_000);

const SOURCE = join(import.meta.dir, "..", "..", "src", "adapters", "database.ts");
const PROCESSES = 4;
const DATABASES = 20;
/** What the probe of the folder may add to an open of the queue, which every hook pays: a figure to be read, and a bound. */
const PROBE_CALLS = 200;
const PROBE_P95_MS = 25;
const SCHEMA: Schema = { create: "create table if not exists one (id integer)", steps: [] };

test("several processes may open the same new database at the same time", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  // Every process opens database n at the same instant.
  const script = `
    const { openDatabase } = await import(${JSON.stringify(SOURCE)});
    for (let n = 0; n < ${DATABASES}; n++) {
      await Bun.sleep(${Date.now() + 2000} + n * 50 - Date.now());
      openDatabase(${JSON.stringify(folder)} + "/" + n, ${JSON.stringify(SCHEMA)}).close();
    }`;
  const openers = Array.from({ length: PROCESSES }, () =>
    Bun.spawn([process.execPath, "-e", script], { stderr: "ignore" }),
  );
  const codes = await Promise.all(openers.map((opener) => opener.exited));
  expect(codes).toEqual(Array(PROCESSES).fill(0));
  rmSync(folder, { recursive: true });
});

test("the folder probe costs an open of the queue little, and leaves nothing in the folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  openDatabase(file, SCHEMA).close();
  const times = Array.from({ length: PROBE_CALLS }, () => {
    const start = performance.now();
    readDatabase(file, 0)?.close();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const p95 = times[Math.floor(PROBE_CALLS * 0.95)] ?? 0;
  console.log(
    `open of the queue: p50 ${(times[PROBE_CALLS / 2] ?? 0).toFixed(2)} ms, p95 ${p95.toFixed(2)} ms`,
  );
  expect(p95).toBeLessThan(PROBE_P95_MS);
  expect(readdirSync(folder).filter((name) => name.startsWith(".menisk-probe"))).toEqual([]);
  rmSync(folder, { recursive: true });
});

test("the processes that read the queue at once do not meet on the file of the folder probe", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  openDatabase(file, SCHEMA).close();
  const script = `
    const { readDatabase } = await import(${JSON.stringify(SOURCE)});
    await Bun.sleep(${Date.now() + 1500} - Date.now());
    for (let n = 0; n < ${PROBE_CALLS}; n++) readDatabase(${JSON.stringify(file)}, 0)?.close();`;
  const readers = Array.from({ length: PROCESSES }, () =>
    Bun.spawn([process.execPath, "-e", script], { stderr: "inherit" }),
  );
  const codes = await Promise.all(readers.map((reader) => reader.exited));
  expect(codes).toEqual(Array(PROCESSES).fill(0));
  expect(readdirSync(folder).filter((name) => name.startsWith(".menisk-probe"))).toEqual([]);
  rmSync(folder, { recursive: true });
});

test("two processes have two probe files", () => {
  expect(probeName(1)).not.toBe(probeName(2));
  expect(probeName(process.pid)).toContain(String(process.pid));
});

test("what an open that found no file means, from the file before it and the one after", () => {
  expect(absence("1", undefined)).toEqual({ is: "no queue" });
  expect(absence("1", "2")).toEqual({ is: "replaced", by: "2" });
  // The same file before and after, and the open failed: it will not open the next time either.
  expect(absence("1", "1")).toEqual({ is: "same file" });
});

test("a reused inode is not the same file: the birth time tells them apart", () => {
  const file = { dev: 1n, ino: 7n, birthtimeNs: 100n };
  expect(idOf(file)).toBe(idOf({ ...file }));
  expect(idOf({ ...file, birthtimeNs: 200n })).not.toBe(idOf(file));
  expect(idOf({ ...file, dev: 2n })).not.toBe(idOf(file));
  expect(idOf({ ...file, ino: 8n })).not.toBe(idOf(file));
});

test("no file and an empty file are no queue, a made one is read, and one that cannot be opened is unusable", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  expect(readDatabase(file, 100)).toBeUndefined();
  writeFileSync(file, "");
  expect(readDatabase(file, 100)).toBeUndefined();
  openDatabase(file, SCHEMA).close();
  const made = readDatabase(file, 100);
  expect(made).toBeDefined();
  made?.close();
  // A file that is there and cannot be read is no race: it does not open the next time either.
  if (process.getuid?.() !== 0) {
    chmodSync(file, 0o000);
    expect(() => readDatabase(file, 100)).toThrow(Unsupported);
  }
  rmSync(folder, { recursive: true });
});

test("a database opened to read waits for a writer for the wait it is given", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  openDatabase(file, SCHEMA).close();
  for (const wait of TIMED_WAITS) {
    const reader = readDatabase(file, wait);
    expect(reader?.query("pragma busy_timeout").get()).toEqual({ timeout: wait });
    reader?.close();
  }
  rmSync(folder, { recursive: true });
});

test("the id of a real file holds through a write from another connection and changes when another file takes its place", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  try {
    openDatabase(file, SCHEMA).close();
    const before = fileIdOf(file);
    expect(before).toBeDefined();
    const other = openDatabase(file, SCHEMA);
    other.run("insert into one (id) values (1)");
    other.close();
    expect(fileIdOf(file)).toBe(before);
    // The first file is kept aside, not deleted, so the new one cannot reuse its inode on a system with no birth time.
    renameSync(file, `${file}.first`);
    openDatabase(file, SCHEMA).close();
    const after = fileIdOf(file);
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

/** How a file is looked for, answering `ids` one after the other (none left: no file) and counting the looks. */
const looking = (...ids: (string | undefined)[]) => {
  const answers = [...ids];
  let looks = 0;
  const look: typeof fileIdOf = () => {
    looks += 1;
    return answers.shift();
  };
  return Object.assign(look, { looks: () => looks });
};

/** A look that finds a file before the open (one that is gone by then) and, after its failure, a new one made in its place. */
const replacedBetweenLooks = (file: string, make: () => void) => {
  let looks = 0;
  const look: typeof fileIdOf = () => {
    looks += 1;
    if (looks === 1) return "gone";
    if (looks === 2) make();
    return fileIdOf(file);
  };
  return look;
};

/** The two ways an open can run, so that one rule is tried on both. */
const OPENS: Record<string, (file: string, lookFor: typeof fileIdOf) => Database | undefined> = {
  reader: (file, lookFor) => readDatabase(file, 100, lookFor),
  writer: (file, lookFor) => openDatabase(file, SCHEMA, { create: false }, lookFor),
};

describe.each(Object.entries(OPENS))(
  "an open of a file that may not be there, as a %s",
  (_, open) => {
    const inFolder = (use: (file: string) => void) => {
      const folder = mkdtempSync(join(tmpdir(), "menisk-"));
      try {
        use(join(folder, "queue.db"));
      } finally {
        rmSync(folder, { recursive: true });
      }
    };

    test("no file at the look is no queue and nothing is opened: a file made after it is not read", () =>
      inFolder((file) => {
        openDatabase(file, SCHEMA).close();
        expect(open(file, looking(undefined))).toBeUndefined();
      }));

    test("a file that is gone by the open is no queue", () =>
      inFolder((file) => {
        const seen = looking("1", undefined);
        expect(open(file, seen)).toBeUndefined();
        expect(seen.looks()).toBe(2);
      }));

    test("a file replaced while it opened is opened again, once, and read", () =>
      inFolder((file) => {
        const found = open(
          file,
          replacedBetweenLooks(file, () => openDatabase(file, SCHEMA).close()),
        );
        expect(found).toBeDefined();
        found?.close();
      }));

    test("a file that changes again is NoAnswer after two opens, never a third", () =>
      inFolder((file) => {
        const seen = looking("1", "2", "3", "4");
        expect(() => open(file, seen)).toThrow(NoAnswer);
        expect(seen.looks()).toBe(3);
      }));

    test("a file that cannot be written is unusable, empty or not, and is not opened", () =>
      inFolder((file) => {
        if (process.getuid?.() === 0) return;
        openDatabase(file, SCHEMA).close();
        let restore = unwritable(file, "file");
        try {
          expect(() => open(file, looking("1", "1"))).toThrow(Unsupported);
        } finally {
          restore();
        }
        rmSync(file);
        writeFileSync(file, "");
        restore = unwritable(file, "file");
        try {
          expect(() => open(file, looking("1", "1"))).toThrow(Unsupported);
        } finally {
          restore();
        }
      }));

    test("a folder that cannot be written is unusable before the file is looked for", () =>
      inFolder((file) => {
        if (process.getuid?.() === 0) return;
        const looked = looking(undefined);
        const restore = unwritable(dirname(file), "folder");
        try {
          expect(() => open(file, looked)).toThrow(Unsupported);
        } finally {
          restore();
        }
        expect(looked.looks()).toBe(0);
      }));

    test("no folder is no queue", () =>
      inFolder((file) => {
        expect(open(join(dirname(file), "none", "queue.db"), looking("1"))).toBeUndefined();
      }));

    test("a file made in its place that cannot be opened is unusable, after two opens", () =>
      inFolder((file) => {
        if (process.getuid?.() === 0) return;
        const lock = () => {
          openDatabase(file, SCHEMA).close();
          chmodSync(file, 0o000);
        };
        expect(() => open(file, replacedBetweenLooks(file, lock))).toThrow(Unsupported);
      }));
  },
);

test("a failure of any code is judged by the file id: another file in its place is opened again", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  writeFileSync(file, "this is not a database, and is long enough to be read as a header");
  const made = () => {
    rmSync(file);
    openDatabase(file, SCHEMA).close();
  };
  // The open fails as a file that is not a database; the look finds another file, made meanwhile: it is read.
  let looks = 0;
  const look: typeof fileIdOf = () => {
    looks += 1;
    if (looks === 1) return "garbage";
    made();
    return fileIdOf(file);
  };
  const found = openDatabase(file, SCHEMA, { create: false }, look);
  expect(found).toBeDefined();
  found?.close();
  // The same file, still not a database: said as it is.
  writeFileSync(file, "this is not a database, and is long enough to be read as a header");
  expect(() => openDatabase(file, SCHEMA, { create: false }, looking("1", "1"))).toThrow(
    Unsupported,
  );
  rmSync(folder, { recursive: true });
});

test("a database opened without making one is none where no file lies, and makes neither file nor folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "made-by-run", "queue.db");

  expect(openDatabase(file, SCHEMA, { create: false })).toBeUndefined();
  expect(existsSync(join(folder, "made-by-run"))).toBe(false);
  openDatabase(file, SCHEMA).close();
  const made = openDatabase(file, SCHEMA, { create: false });
  expect(made).toBeDefined();
  made?.close();
  rmSync(folder, { recursive: true });
});

describe("a read that meets a write that died halfway", () => {
  const hot = () => Object.assign(new Error("hot journal"), { code: "SQLITE_READONLY_ROLLBACK" });
  const busy = () => Object.assign(new Error("busy"), { code: "SQLITE_BUSY" });
  const WAIT = 50;
  /** A read that meets the journal the first time and answers the second. */
  const meetsOnce = () => {
    let reads = 0;
    return () => {
      if (++reads === 1) throw hot();
      return "answered";
    };
  };

  test("repairs it through the existing file, never making one, for the wait of the reader, and reads again", () => {
    const making: unknown[] = [];
    const repairWith = (_path: string, _schema: Schema, how: Making) => {
      making.push(how);
      return undefined;
    };
    expect(readRepairing("/queue.db", WAIT, meetsOnce(), repairWith)).toBe("answered");
    expect(making).toEqual([{ create: false, wait: WAIT }]);
  });

  test("does not make a queue that is gone when it is repaired", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    expect(readRepairing(file, WAIT, meetsOnce())).toBe("answered");
    expect(existsSync(file)).toBe(false);
    rmSync(folder, { recursive: true });
  });

  test("a busy read is said as it is: never repaired, never read again", () => {
    // One busy wait per step and busy is never retried; there is no total deadline for a reading.
    let reads = 0;
    const repairs: unknown[] = [];
    const reading = () => {
      reads++;
      throw busy();
    };
    const repairWith = (path: string, _schema: Schema, how: Making) => {
      repairs.push([path, how]);
      return undefined;
    };
    expect(() => readRepairing("/queue.db", WAIT, reading, repairWith)).toThrow("busy");
    expect(reads).toBe(1);
    expect(repairs).toEqual([]);
  });

  test("the repair opens the file with the wait of the reader, never the writer's", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    openDatabase(file, SCHEMA).close();
    for (const wait of TIMED_WAITS) {
      const seen: unknown[] = [];
      const repairWith = (path: string, schema: Schema, how: Making) => {
        const repair = openDatabase(path, schema, how);
        seen.push(repair?.query("pragma busy_timeout").get());
        return repair;
      };
      readRepairing(file, wait, meetsOnce(), repairWith);
      expect(seen).toEqual([{ timeout: wait }]);
    }
    rmSync(folder, { recursive: true });
  });

  /**
   * The repair waits at least the wait it is given and is busy. That the wait is the reader's is the test above; no
   * upper bound is timed here, since a loaded runner takes any time beyond the wait.
   */
  test.each(TIMED_WAITS)(
    "a repair that meets a writer at work waits the reader's wait and is busy (%i ms)",
    (wait) => {
      const folder = mkdtempSync(join(tmpdir(), "menisk-"));
      const file = join(folder, "queue.db");
      openDatabase(file, SCHEMA).close();
      const holder = new Database(file);
      holder.run("begin exclusive");
      const asked = performance.now();
      const met = (() => {
        try {
          readRepairing(file, wait, meetsOnce());
        } catch (error) {
          return error;
        }
      })();
      const waited = performance.now() - asked;
      holder.run("rollback");
      holder.close();
      rmSync(folder, { recursive: true });
      expect(isBusy(met)).toBe(true);
      expect(waited).toBeGreaterThanOrEqual(wait);
    },
  );

  test("says it in one sentence, with the cause of the repair, when the repair fails or the journal stays", () => {
    const failure = new Error("cannot repair");
    const failing = () => {
      throw failure;
    };
    const failed = (() => {
      try {
        readRepairing("/queue.db", WAIT, meetsOnce(), failing);
      } catch (error) {
        return error;
      }
    })();
    if (!(failed instanceof NoAnswer)) throw new Error("the failure was not said");
    expect(failed.message).toContain("stopped halfway");
    expect(failed.cause).toBe(failure);

    const stays = () => {
      throw hot();
    };
    expect(() => readRepairing("/queue.db", WAIT, stays, () => undefined)).toThrow(NoAnswer);
  });

  test("leaves any other error alone", () => {
    const other = new Error("other");
    expect(() =>
      readRepairing("/queue.db", WAIT, () => {
        throw other;
      }),
    ).toThrow(other);
  });
});
