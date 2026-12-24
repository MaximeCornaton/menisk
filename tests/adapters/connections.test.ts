import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  AlreadyOpen,
  type BusyAdvice,
  Closed,
  type Connection,
  failureOf,
  type Handle,
  Nested,
  NoAct,
  type Place,
  type Schema,
  StrayBusy,
} from "../../src/adapters/connections.ts";
import { fileIdOf } from "../../src/adapters/database.ts";
import { Busy, FileGone, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { ACT_WAITS, LockBusy } from "../../src/domain/acts.ts";
import type { WriteVerdict } from "../../src/domain/write-verdict.ts";
import { heldAgainstWriting, unwritable } from "../denied.ts";
import {
  FILES_CAN_BE_HELD,
  HELD_FILES_MOVE,
  HELD_FILES_SHOW,
  PLATFORM,
  POSIX_MODES,
} from "../platform.ts";
import {
  attemptOf,
  removeFolder,
  type SqliteCode,
  simulatedProcess,
  sqliteError,
  testActs,
} from "../support.ts";
import { leaveStatementsAlive } from "./alive-statements.ts";
import { holdLock } from "./holder.ts";

/** The version of SQLite this run uses, asked of a database that lives in memory. */
const SQLITE_VERSION = (() => {
  const db = new Database(":memory:");
  const version = db.query<{ v: string }, []>("select sqlite_version() as v").get()?.v ?? "unknown";
  db.close();
  return version;
})();

const SCHEMA: Schema = { create: ["create table if not exists one (id integer)"], steps: [] };
const SUPPORT = join(import.meta.dir, "..", "support.ts");

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  file = join(folder, "queue.db");
});
afterEach(() => removeFolder(folder));

const NOUN = "the queue";
/** A system that says nothing of why a path cannot be written. */
const silent = (): WriteVerdict => "unknown";
const place = (mode: Place["mode"], create = false): Place => ({
  noun: NOUN,
  mode,
  busy: "none",
  schema: SCHEMA,
  create,
});
const writing = (path = file, lookFor: typeof fileIdOf = fileIdOf) =>
  simulatedProcess({ lookFor }).open(path, place("write", true));

/** One act of a connection that does nothing but ask whether a file lies there. */
const act = <T>(connection: Connection, work: (handle: Handle) => T): T =>
  connection.act(attemptOf(), () => work(connection.handle));

const insert = (db: Handle) => db.run("insert into one (id) values (1)");

const made = () => {
  const connection = writing();
  act(connection, insert);
  connection.close();
};

describe("one connection to a file, in one process", () => {
  test("several processes may open the same new database at the same time", async () => {
    const database = join(folder, "shared.db");
    // Every process connects to the file at the same instant: each is a process of its own, with its own registry.
    const script = `
      const { attemptOf, simulatedProcess } = await import(${JSON.stringify(SUPPORT)});
      const attempt = attemptOf();
      for (let n = 0; n < 20; n++) {
        await Bun.sleep(${Date.now() + 2000} + n * 50 - Date.now());
        const connection = simulatedProcess().open(${JSON.stringify(`${database}.`)} + n, {
          noun: "the queue",
          mode: "write",
          busy: "none",
          create: true,
          schema: { create: ["create table if not exists one (id integer)"], steps: [] },
        });
        connection.act(attempt, () => undefined);
        connection.close();
      }`;
    const opened = Array.from({ length: 4 }, () =>
      Bun.spawn([process.execPath, "-e", script], { stderr: "ignore" }),
    );
    expect(await Promise.all(opened.map((one) => one.exited))).toEqual([0, 0, 0, 0]);
  });

  test("a second connection to the file of the first is AlreadyOpen, and the first is not broken", () => {
    const processOne = simulatedProcess();
    const first = processOne.open(file, place("write", true));
    const second = processOne.open(file, place("read"));
    act(first, (db) => db.run("insert into one (id) values (1)"));
    expect(() => act(second, () => undefined)).toThrow(AlreadyOpen);
    expect(act(first, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 1 });
  });

  test("a symlink to the file is the same file", () => {
    const processOne = simulatedProcess();
    const first = processOne.open(file, place("write", true));
    act(first, () => undefined);
    const link = join(folder, "link.db");
    symlinkSync(file, link);
    expect(() => act(processOne.open(link, place("read")), () => undefined)).toThrow(AlreadyOpen);
  });

  test("a file is free again once its connection is closed", () => {
    const processOne = simulatedProcess();
    const first = processOne.open(file, place("write", true));
    act(first, () => undefined);
    first.close();
    const second = processOne.open(file, place("write"));
    expect(() => act(second, () => undefined)).not.toThrow();
  });

  test("the file of a connection that failed to connect is not held", () => {
    const processOne = simulatedProcess();
    writeFileSync(file, "this is not a database, and is long enough to be read as a header");
    expect(() => act(processOne.open(file, place("write")), () => undefined)).toThrow(Unsupported);
    rmSync(file);
    expect(() => act(processOne.open(file, place("write", true)), () => undefined)).not.toThrow();
  });

  test("memory is never keyed: two connections to memory are two databases", () => {
    const processOne = simulatedProcess();
    const one = processOne.open(":memory:", place("write", true));
    const other = processOne.open(":memory:", place("write", true));
    act(one, (db) => db.run("insert into one (id) values (1)"));
    expect(act(other, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 0 });
  });

  test("a busy second connection no longer breaks the first: the second is refused before it can be busy", async () => {
    made();
    const processOne = simulatedProcess();
    const first = processOne.open(file, place("write"));
    act(first, () => undefined);
    const holder = await holdLock(file);
    try {
      // What met a busy lock and was closed broke the first on the system SQLite of macOS: it is never opened.
      expect(() => act(processOne.open(file, place("read")), () => undefined)).toThrow(AlreadyOpen);
      // The first meets the holder as busy, which is the one answer there is to a lock held by another process.
      expect(() =>
        first.act(
          testActs({ table: { ...ACT_WAITS, runPoll: { ...ACT_WAITS.runPoll, wait: 100 } } }).run(
            "runPoll",
            (a) => a.attempt(),
          ),
          () => undefined,
        ),
      ).toThrow(LockBusy);
    } finally {
      await holder.release();
    }
    expect(act(first, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 1 });
  });

  /** The version of SQLite that breaks: the one the system of macOS ships. */
  const BREAKING = "3.43.2";

  test(`control on SQLite ${SQLITE_VERSION}, ${PLATFORM}: a second raw connection that met a busy lock breaks the first on the version that does`, async () => {
    made();
    const first = new Database(file, { strict: true });
    first.run("select count(*) from one");
    const holder = await holdLock(file);
    const second = new Database(file, { strict: true });
    second.run("pragma busy_timeout = 50");
    try {
      second.run("begin");
      second.query("select count(*) from sqlite_master").get();
    } catch {
      // Busy, as expected: the holder has the file.
    }
    second.close();
    await holder.release();
    const broke = (() => {
      try {
        first.run("begin");
        first.query("select count(*) from one").get();
        first.run("rollback");
        return false;
      } catch (error) {
        return error instanceof Error && "code" in error && error.code === "SQLITE_IOERR_LOCK";
      }
    })();
    first.close();
    // Where the version is the one that breaks, it breaks (this is what the registry exists for); elsewhere the
    // answer is only shown, so that a run on another system tells what that system does.
    console.log(
      `control: SQLite ${SQLITE_VERSION} on ${PLATFORM}, the first connection broke: ${broke}`,
    );
    if (SQLITE_VERSION === BREAKING) expect(broke).toBe(true);
  });
});

describe("the life of a connection", () => {
  test("closing twice is closing once, and a closed connection is used no more", () => {
    const connection = writing();
    act(connection, () => undefined);
    connection.close();
    expect(() => connection.close()).not.toThrow();
    expect(() => act(connection, () => undefined)).toThrow(Closed);
  });

  test("a busy met by the work of an act is a stray busy, and the act leaves nothing open", () => {
    const connection = writing();
    act(connection, (db) => db.run("insert into one (id) values (1)"));
    const busy = sqliteError("SQLITE_BUSY");
    expect(() =>
      act(connection, () => {
        throw busy;
      }),
    ).toThrow(StrayBusy);
    expect(act(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 1,
    });
  });

  test("looking for the file inside an act is Nested, and the act goes on", () => {
    const connection = writing();
    const result = connection.act(attemptOf(), () => {
      expect(() => connection.hasFile()).toThrow(Nested);
      return "done";
    });
    expect(result).toBe("done");
  });

  test("an act inside an act is Nested, and the first act goes on", () => {
    const connection = writing();
    const result = connection.act(attemptOf(), () => {
      expect(() => connection.act(attemptOf(), () => undefined)).toThrow(Nested);
      return "done";
    });
    expect(result).toBe("done");
  });

  test("a statement outside an act is NoAct", () => {
    const connection = writing();
    expect(() => connection.handle).toThrow(NoAct);
    act(connection, () => undefined);
    expect(() => connection.handle).toThrow(NoAct);
  });

  test("a failed act leaves no transaction open and nothing written", () => {
    const connection = writing();
    act(connection, () => undefined);
    expect(() =>
      act(connection, (db) => {
        db.run("insert into one (id) values (1)");
        throw new Error("the work failed");
      }),
    ).toThrow("the work failed");
    const other = new Database(file, { strict: true });
    // A lock still held would make this busy at once: the wait of this connection is none.
    other.run("begin exclusive");
    expect(other.query("select count(*) as n from one").get()).toEqual({ n: 0 });
    other.run("rollback");
    other.close();
    expect(act(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
  });

  test.skipIf(!HELD_FILES_MOVE)(
    "a writer is told that its file was replaced, and its next act opens what lies there",
    () => {
      const connection = writing();
      act(connection, (db) => db.run("insert into one (id) values (1)"));
      renameSync(file, `${file}.first`);
      new Database(file, { strict: true }).close();
      expect(() => act(connection, () => undefined)).toThrow(FileGone);
      expect(act(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
        n: 0,
      });
    },
  );

  test("a connection that fell back to read-only lets the file go, and writes once it can", () => {
    if (process.getuid?.() === 0) return;
    made();
    const restore = unwritable(file, "file");
    const connection = writing();
    const insert = () => act(connection, (db) => db.run("insert into one (id) values (2)"));
    expect(insert).toThrow(Unsupported);
    restore();
    expect(insert).not.toThrow();
  });

  test.skipIf(!HELD_FILES_MOVE)(
    "a reader reads the file that replaced its own, and says nothing",
    () => {
      made();
      const reader = simulatedProcess().open(file, place("read"));
      expect(act(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
        n: 1,
      });
      renameSync(file, `${file}.first`);
      const replacement = writing();
      act(replacement, () => undefined);
      replacement.close();
      expect(act(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
        n: 0,
      });
    },
  );

  test.skipIf(!HELD_FILES_MOVE)(
    "a file replaced between the id before the open and the id after it is opened again, and read",
    () => {
      made();
      let looks = 0;
      const replacedAtTheOpen: typeof fileIdOf = (path) => {
        looks += 1;
        if (looks === 2) {
          renameSync(file, `${file}.first`);
          const replacement = writing(file);
          act(replacement, () => undefined);
          replacement.close();
        }
        return fileIdOf(path);
      };
      const connection = simulatedProcess({ lookFor: replacedAtTheOpen }).open(file, place("read"));
      // The file it found first had one row; the one that took its place has none, and is the one that is read.
      expect(act(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
        n: 0,
      });
    },
  );

  test("a connection that was not told which file it holds reads the id of the file after its open, and keys by it", () => {
    made();
    const processOne = simulatedProcess({ lookFor: (path) => fileIdOf(path) });
    act(processOne.open(file, place("read")), () => undefined);
    expect(() => act(processOne.open(file, place("write")), () => undefined)).toThrow(AlreadyOpen);
  });
});

describe("what a connection makes, and what it does not", () => {
  test("a reader makes neither the file nor its folder, and none is an empty queue", () => {
    const missing = join(folder, "not-made", "queue.db");
    const reader = simulatedProcess().open(missing, place("read"));
    expect(act(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 0 });
    expect(existsSync(dirname(missing))).toBe(false);
    expect(reader.hasFile()).toBe(false);
  });

  test("a writer that makes the queue says so, and one that does not makes nothing", () => {
    const missing = join(folder, "made-by-run", "queue.db");
    const apart = simulatedProcess().open(missing, place("write"));
    act(apart, () => undefined);
    expect(existsSync(dirname(missing))).toBe(false);
    const making = simulatedProcess().open(missing, place("write", true));
    act(making, () => undefined);
    expect(existsSync(missing)).toBe(true);
  });

  test("a file with nothing in it is made by the first act of a writer, and read as empty by a reader", () => {
    writeFileSync(file, "");
    const reader = simulatedProcess().open(file, place("read"));
    expect(act(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 0 });
    expect(statSync(file).size).toBe(0);
    const writer = simulatedProcess().open(file, place("write"));
    act(writer, (db) => db.run("insert into one (id) values (1)"));
    expect(statSync(file).size).toBeGreaterThan(0);
  });

  test("a reader of a made file that lacks the tables makes none", () => {
    const other = new Database(file, { strict: true });
    other.run("create table elsewhere (id integer)");
    other.close();
    const reader = simulatedProcess().open(file, place("read"));
    expect(() => act(reader, (db) => db.query("select * from one").get())).toThrow();
    const seen = new Database(file, { readonly: true });
    expect(seen.query("select name from sqlite_master").all()).toEqual([{ name: "elsewhere" }]);
    seen.close();
  });

  test("the schema is made once, by the first act, inside its transaction", () => {
    const made: string[] = [];
    const counting: Schema = {
      create: ["create table if not exists one (id integer)"],
      steps: [() => void made.push("step")],
    };
    const connection = simulatedProcess().open(file, {
      noun: NOUN,
      mode: "write",
      busy: "none",
      create: true,
      schema: counting,
    });
    expect(made).toEqual([]);
    act(connection, () => undefined);
    act(connection, () => undefined);
    expect(made).toEqual(["step"]);
  });

  test("the wait of each attempt is set at each attempt, not once", () => {
    const connection = writing();
    const waited = (wait: number) => {
      const table = { ...ACT_WAITS, runPoll: { ...ACT_WAITS.runPoll, wait } };
      const attempt = testActs({ table }).run("runPoll", (act) => act.attempt());
      return connection.act(attempt, () => connection.handle.query("pragma busy_timeout").get());
    };
    expect([waited(300), waited(700), waited(300)]).toEqual([
      { timeout: 300 },
      { timeout: 700 },
      { timeout: 300 },
    ]);
  });
});

describe.each(["read", "write"] as const)(
  "an open of a file that may not be there, as a %s",
  (mode) => {
    const connect = (path: string, lookFor: typeof fileIdOf = fileIdOf) =>
      simulatedProcess({ lookFor }).open(path, place(mode));
    const looking = (...ids: (string | undefined)[]) => {
      const answers = [...ids];
      let looks = 0;
      const look: typeof fileIdOf = () => {
        looks += 1;
        return answers.shift();
      };
      return Object.assign(look, { looks: () => looks });
    };

    test("no file at the look is no queue and nothing is opened: a file made after it is not read", () => {
      made();
      const connection = connect(file, looking(undefined));
      expect(connection.hasFile()).toBe(false);
    });

    test("a file that is gone by the open is no queue", () => {
      made();
      const seen = looking("1", undefined);
      expect(connect(file, seen).hasFile()).toBe(false);
      // Before the open, after it (the id the connection is keyed by), and after the failure that says it moved.
      expect(seen.looks()).toBe(3);
    });

    test("a file that changes again is NoAnswer after two opens, never a third", () => {
      made();
      const seen = looking("1", "2", "3", "4", "5");
      expect(() => connect(file, seen).hasFile()).toThrow(NoAnswer);
      expect(seen.looks()).toBe(5);
    });

    test("a file that cannot be written is unusable, empty or not, and is not opened", () => {
      if (process.getuid?.() === 0) return;
      made();
      const refused = () => {
        const restore = unwritable(file, "file");
        try {
          expect(() => connect(file).hasFile()).toThrow(Unsupported);
        } finally {
          restore();
        }
      };
      refused();
      rmSync(file);
      writeFileSync(file, "");
      refused();
    });

    test("a folder that cannot be written is unusable before the file is looked for", () => {
      if (process.getuid?.() === 0) return;
      const looked = looking(undefined);
      const restore = unwritable(folder, "folder");
      try {
        expect(() => connect(file, looked).hasFile()).toThrow(Unsupported);
      } finally {
        restore();
      }
      expect(looked.looks()).toBe(0);
    });

    test("no folder is no queue", () => {
      expect(connect(join(folder, "none", "queue.db")).hasFile()).toBe(false);
    });

    test("a file that is not a database is unusable, and said as it is", () => {
      writeFileSync(file, "this is not a database, and is long enough to be read as a header");
      expect(() => act(connect(file), () => undefined)).toThrow(Unsupported);
    });
  },
);

test("a queue that the system refuses to have written is not made", () => {
  const refusing = simulatedProcess({ system: { writeVerdict: () => "refused" } });
  const connection = refusing.open(file, place("write", true));
  expect(() => act(connection, () => undefined)).toThrow(
    new Unsupported(`${NOUN} cannot be used: cannot be written`),
  );
  expect(existsSync(file)).toBe(false);
});

test("a folder that cannot be made says its own code: the system is not asked why", () => {
  const taken = join(folder, "taken");
  writeFileSync(taken, "");
  let asked = 0;
  const writeVerdict = (): WriteVerdict => {
    asked += 1;
    return "refused";
  };
  const connections = simulatedProcess({ system: { writeVerdict } });
  const connection = connections.open(join(taken, "menisk", "queue.db"), place("write", true));
  expect(() => act(connection, () => undefined)).toThrow(Unsupported);
  expect(asked).toBe(0);
});

describe("what a code of SQLite says of a database, and when the system is asked why", () => {
  const told = (code: SqliteCode, verdict: WriteVerdict) => {
    let asked = 0;
    const error = sqliteError(code);
    const ask = () => {
      asked += 1;
      return verdict;
    };
    return { asked: () => asked, error, said: failureOf(error, "other", ask, NOUN) };
  };

  test.each<[SqliteCode, WriteVerdict, string]>([
    ["SQLITE_READONLY", "refused", ": cannot be written"],
    ["SQLITE_CANTOPEN", "held", ": held by another process"],
    ["SQLITE_PERM", "refused", ": cannot be written"],
    ["SQLITE_IOERR", "unknown", " (SQLITE_IOERR)"],
    ["SQLITE_READONLY", "unknown", " (SQLITE_READONLY)"],
  ])("%s says less than why, so the system is asked once: %s", (code, verdict, why) => {
    const { asked, error, said } = told(code, verdict);
    expect(said).toEqual(new Unsupported(`${NOUN} cannot be used${why}`, { cause: error }));
    expect(asked()).toBe(1);
  });

  test.each<[SqliteCode]>([
    ["SQLITE_NOTADB"],
    ["SQLITE_CORRUPT"],
    ["SQLITE_AUTH"],
    ["SQLITE_FULL"],
  ])("%s says all of why: nothing is asked", (code) => {
    const { asked, error, said } = told(code, "refused");
    expect(said).toEqual(new Unsupported(`${NOUN} cannot be used (${code})`, { cause: error }));
    expect(asked()).toBe(0);
  });

  test.each<[SqliteCode]>([["SQLITE_BUSY"], ["SQLITE_IOERR_VNODE"], ["SQLITE_ERROR"]])(
    "%s is no database that cannot be used: nothing is asked",
    (code) => {
      const { asked, said } = told(code, "refused");
      expect(said).not.toBeInstanceOf(Unsupported);
      expect(asked()).toBe(0);
    },
  );
});

describe.skipIf(!FILES_CAN_BE_HELD)("a file that another process holds against writing", () => {
  test.each([["with its schema"], ["empty"]])("is said to be held, %s", async (state) => {
    if (state === "empty") writeFileSync(file, "");
    else made();
    const release = await heldAgainstWriting(file);
    try {
      // A transaction that writes nothing is one SQLite opens a held file for, to read: the act has to write.
      expect(() => act(writing(), insert)).toThrow(
        new Unsupported(`${NOUN} cannot be used: held by another process`),
      );
    } finally {
      await release();
    }
  });
});

test("a queue folder that cannot be made is a queue that cannot be used, whatever the reason", () => {
  // A link to a disk that is not there, and a file where a folder should be: two reasons, neither one of a list.
  const unplugged = join(folder, "unplugged-link");
  symlinkSync(join(folder, "unplugged", "menisk"), unplugged);
  const taken = join(folder, "taken");
  writeFileSync(taken, "");
  for (const where of [unplugged, join(taken, "menisk")]) {
    const connection = writing(join(where, "queue.db"));
    expect(() => act(connection, () => undefined)).toThrow(Unsupported);
  }
});

test.skipIf(!POSIX_MODES)(
  "a folder is made for the queue at 0700 only by a connection that makes it",
  () => {
    const nested = join(folder, "a", "b", "queue.db");
    mkdirSync(join(folder, "a"));
    const connection = simulatedProcess().open(nested, place("write", true));
    act(connection, () => undefined);
    expect(statSync(dirname(nested)).mode & 0o777).toBe(0o700);
  },
);

describe("what an error of the database says, in one place", () => {
  test.each<[SqliteCode, typeof FileGone]>([
    ["SQLITE_IOERR_VNODE", FileGone],
    ["SQLITE_READONLY_DBMOVED", FileGone],
  ])("%s is told as a fact", (code, kind) => {
    expect(failureOf(sqliteError(code), "other", silent, NOUN)).toBeInstanceOf(kind);
  });

  // Each carries what SQLite says of a busy database, which would be told again as another fact: what was told stays told.
  test("an error that was already told is left as it is, whatever its code and the phase", () => {
    const told = [
      new LockBusy("a"),
      new StrayBusy("b"),
      new FileGone("c"),
      new Unsupported("d"),
    ].map((error) => Object.assign(error, sqliteError("SQLITE_BUSY")));
    for (const error of told) {
      expect(failureOf(error, "acquire", silent, NOUN)).toBe(error);
      expect(failureOf(error, "other", silent, NOUN)).toBe(error);
    }
  });

  test("an error with no code of the database is left as it is", () => {
    // The last one is what reading a file of someone else raises inside an act: it says nothing of the database.
    for (const error of [
      new Error("no such table"),
      sqliteError("SQLITE_ERROR"),
      Object.assign(new Error("failed"), { code: "EACCES" }),
      // libuv numbers the errors of Windows below -4000: this one meets SQLite's busy under the mask.
      Object.assign(new Error("failed"), { code: "EADDRINUSE", errno: -4091 }),
    ])
      expect(failureOf(error, "other", silent, NOUN)).toBe(error);
  });

  test.each<SqliteCode>(["SQLITE_BUSY", "SQLITE_BUSY_RECOVERY"])(
    "%s is a lock held while it is acquired, and a stray busy anywhere else",
    (code) => {
      expect(failureOf(sqliteError(code), "acquire", silent, NOUN)).toBeInstanceOf(LockBusy);
      expect(failureOf(sqliteError(code), "other", silent, NOUN)).toBeInstanceOf(StrayBusy);
    },
  );
});

/**
 * More than the 20 statements that Bun keeps, and finalizes, unasked: past them a single one left alive holds the
 * file, so ten more are enough to show it.
 */
const MANY = 30;
/** A statement is prepared once per text, so each of these is one more statement. */
const manyStatements = (handle: Handle) => {
  for (let n = 0; n < MANY; n++) handle.query(`select ${n}`).get();
};
/** Past every descriptor that a test process has open. */
const MOST_DESCRIPTORS = 256;

/** How many descriptors of this process are open on the file at `path`. */
function descriptorsOn(path: string): number {
  const { dev, ino } = statSync(path);
  let open = 0;
  for (let descriptor = 0; descriptor < MOST_DESCRIPTORS; descriptor++) {
    try {
      const seen = fstatSync(descriptor);
      if (seen.dev === dev && seen.ino === ino) open++;
    } catch {
      // Nothing is open under this number.
    }
  }
  return open;
}

describe.skipIf(!HELD_FILES_SHOW)("a file that is let go is not held", () => {
  test("after many statements, by a close", () => {
    const connection = writing();
    act(connection, manyStatements);
    expect(descriptorsOn(file)).toBeGreaterThan(0);
    connection.close();
    expect(descriptorsOn(file)).toBe(0);
  });

  test.each<[string, SqliteCode, typeof FileGone | typeof Unsupported]>([
    ["cannot be used", "SQLITE_CORRUPT", Unsupported],
    ["is gone", "SQLITE_IOERR_VNODE", FileGone],
  ])("after many statements, by a failure that says it %s", (_, code, kind) => {
    const connection = writing();
    act(connection, manyStatements);
    expect(() =>
      act(connection, () => {
        throw sqliteError(code);
      }),
    ).toThrow(kind);
    expect(descriptorsOn(file)).toBe(0);
    connection.close();
  });

  test("a failure that says nothing of the database leaves it open", () => {
    const connection = writing();
    expect(() =>
      act(connection, () => {
        throw Object.assign(new Error("failed"), { code: "EACCES" });
      }),
    ).toThrow("failed");
    expect(descriptorsOn(file)).toBeGreaterThan(0);
    connection.close();
  });
});

describe("every sentence about a database is said from its noun", () => {
  const LEDGER = "the ledger";
  const ledger = (over: Partial<Place> = {}, lookFor: typeof fileIdOf = fileIdOf) =>
    simulatedProcess({ lookFor }).open(over.create === false ? file : join(folder, "queue.db"), {
      ...place("write", true),
      noun: LEDGER,
      ...over,
    });
  const saidOf = (failure: Error, busy: BusyAdvice = "none") =>
    ledger({ busy }).said(() => {
      throw failure;
    });

  test("busy, to who is told and to who may ask again", () => {
    expect(() => saidOf(new LockBusy("held"))).toThrow(new Busy(`${LEDGER} is busy`));
    expect(() => saidOf(new LockBusy("held"), "try again")).toThrow(
      new Busy(`${LEDGER} is busy, try again in a moment`),
    );
  });

  test("deleted", () => {
    expect(() => saidOf(new FileGone("gone"))).toThrow(new NoAnswer(`${LEDGER} was deleted`));
  });

  test("busy where no lock was taken", () => {
    const told = failureOf(sqliteError("SQLITE_BUSY"), "other", silent, LEDGER);
    expect(told).toBeInstanceOf(StrayBusy);
    expect(told).toHaveProperty("message", `${LEDGER} said busy where no lock was taken`);
  });

  test("cannot be used: said by the folder, by the access and by SQLite", () => {
    const taken = join(folder, "taken");
    writeFileSync(taken, "");
    const beneath = simulatedProcess().open(join(taken, "menisk", "queue.db"), {
      ...place("write", true),
      noun: LEDGER,
    });
    expect(() => beneath.hasFile()).toThrow(`${LEDGER} cannot be used (`);
    writeFileSync(file, "this is not a database, and is long enough to be read as a header");
    expect(() => act(ledger(), () => undefined)).toThrow(
      new Unsupported(`${LEDGER} cannot be used (SQLITE_NOTADB)`),
    );
    if (process.getuid?.() === 0) return;
    const restore = unwritable(file, "file");
    try {
      expect(() => ledger({ mode: "read", create: false }).hasFile()).toThrow(
        new Unsupported(`${LEDGER} cannot be used: cannot be written`),
      );
    } finally {
      restore();
    }
  });

  test("moved while it was opened, and keeps changing", () => {
    expect(() => ledger({}, () => undefined).hasFile()).toThrow(
      new NoAnswer(`${LEDGER} moved while it was opened`),
    );
    writeFileSync(file, "not empty, so that a reader opens it");
    let looks = 0;
    const another = () => String(looks++);
    expect(() => ledger({ mode: "read", create: false }, another).hasFile()).toThrow(
      new NoAnswer(`${LEDGER} keeps changing`),
    );
  });
});

test("a statement left alive beside the door does not take the place of what an act is told", () => {
  const alive = leaveStatementsAlive();
  try {
    const connection = writing();
    expect(() =>
      act(connection, (db) => {
        db.query("select 1").get();
        throw sqliteError("SQLITE_FULL");
      }),
    ).toThrow(new Unsupported(`${NOUN} cannot be used (SQLITE_FULL)`));
    expect(alive.held()).toBeGreaterThan(0);
    expect(() => connection.close()).not.toThrow();
  } finally {
    alive.restore();
  }
});
