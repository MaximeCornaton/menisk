import { Database } from "bun:sqlite";
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  absence,
  fileIdOf,
  isBusy,
  openDatabase,
  readDatabase,
  readRepairing,
  type Schema,
} from "../../src/adapters/database.ts";
import { NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { WAIT_SLACK } from "../support.ts";

setDefaultTimeout(60_000);

const SOURCE = join(import.meta.dir, "..", "..", "src", "adapters", "database.ts");
const PROCESSES = 4;
const DATABASES = 20;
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

test("a file that is not there when the open fails is no queue, one made meanwhile is read again", () => {
  expect(absence(false, false)).toBe("no queue");
  // It was there, and was deleted before the open: no queue either.
  expect(absence(true, false)).toBe("no queue");
  // Made while it opened: the open runs again as one of a file that was there.
  expect(absence(false, true)).toBe("just made");
  // There before and now, and the open failed: it will not open the next time either.
  expect(absence(true, true)).toBe("unusable");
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

/** What the file looks like to an open, one answer after the other: before it, then after its failure. */
const seen = (...ids: (string | undefined)[]) => {
  const answers = [...ids];
  return () => answers.shift();
};

/** A look that finds no file before the open and, after its failure, a queue that `menisk run` has just made. */
const madeBetweenLooks = (file: string, make: () => void): typeof fileIdOf => {
  let looks = 0;
  return () => {
    looks += 1;
    if (looks === 1) return undefined;
    if (looks === 2) make();
    return fileIdOf(file);
  };
};

test("a file made while a reader opens is read, once, as a file that was there; one there all along that does not open is unusable", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  const made = readDatabase(
    file,
    100,
    madeBetweenLooks(file, () => openDatabase(file, SCHEMA).close()),
  );
  expect(made).toBeDefined();
  made?.close();
  // A file made while it opened that is still empty is no queue yet, as an empty file is.
  const empty = join(folder, "empty.db");
  expect(
    readDatabase(
      empty,
      100,
      madeBetweenLooks(empty, () => writeFileSync(empty, "")),
    ),
  ).toBeUndefined();
  // There at both looks, and the open still fails: it will not open the next time either.
  expect(() => readDatabase(join(folder, "none.db"), 100, seen("1", "1"))).toThrow(Unsupported);
  expect(readDatabase(join(folder, "none.db"), 100, seen(undefined, undefined))).toBeUndefined();
  rmSync(folder, { recursive: true });
});

test("a file made while an open fails and that cannot be opened is unusable, and is not opened a third time", () => {
  if (process.getuid?.() === 0) return;
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  const lock = () => {
    openDatabase(file, SCHEMA).close();
    chmodSync(file, 0o000);
  };
  expect(() => readDatabase(file, 100, madeBetweenLooks(file, lock))).toThrow(Unsupported);
  rmSync(file, { force: true });
  expect(() => openDatabase(file, SCHEMA, { create: false }, madeBetweenLooks(file, lock))).toThrow(
    Unsupported,
  );
  rmSync(folder, { recursive: true });
});

test("a database opened without making one is none where no file lies, and makes neither file nor folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "made-by-run", "queue.db");

  expect(openDatabase(file, SCHEMA, { create: false })).toBeUndefined();
  expect(existsSync(join(folder, "made-by-run"))).toBe(false);
  // A file made while the open fails is opened again, once, as a file that was there.
  const meanwhile = openDatabase(
    file,
    SCHEMA,
    { create: false },
    madeBetweenLooks(file, () => openDatabase(file, SCHEMA).close()),
  );
  expect(meanwhile).toBeDefined();
  meanwhile?.close();
  rmSync(folder, { recursive: true });
});

describe("a read that meets a write that died halfway", () => {
  const hot = () => Object.assign(new Error("hot journal"), { code: "SQLITE_READONLY_ROLLBACK" });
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
    const repairWith = (
      _path: string,
      _schema: Schema,
      how: { create: boolean; wait?: number },
    ) => {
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

  test.each([300, 700])(
    "a repair that meets a writer at work waits the reader's wait, not the writer's, and is busy (%i ms)",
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
      expect(waited).toBeLessThan(wait + WAIT_SLACK);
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
