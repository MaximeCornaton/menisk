import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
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
  NotWriting,
  type Place,
  type Schema,
  StrayBusy,
} from "../../src/adapters/connections.ts";
import { fileIdOf } from "../../src/adapters/database.ts";
import { Busy, FileGone, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { ACT_WAITS, LockBusy } from "../../src/domain/acts.ts";
import { attemptOf, simulatedProcess, sqliteError, testActs } from "../support.ts";
import { until } from "../until.ts";
import { leaveStatementsAlive } from "./alive-statements.ts";
import { askWrite, holdLock, holdRead, refusesReaders } from "./holder.ts";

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
afterEach(() => {
  chmodSync(folder, 0o700);
  rmSync(folder, { recursive: true });
});

const NOUN = "the queue";
const place = (mode: Place["mode"], create = false): Place => ({
  noun: NOUN,
  mode,
  busy: "none",
  schema: SCHEMA,
  create,
});
const writing = (path = file, lookFor: typeof fileIdOf = fileIdOf) =>
  simulatedProcess({ lookFor }).open(path, place("write", true));

/** One exclusive act of a connection, with the work of the test. */
const act = <T>(connection: Connection, work: (handle: Handle) => T): T =>
  connection.write(attemptOf(), () => work(connection.handle));

/** An attempt that gives up soon: for a lock the test knows is held. */
const shortAttempt = () =>
  testActs({ table: { ...ACT_WAITS, runPoll: { ...ACT_WAITS.runPoll, wait: 100 } } }).run(
    "runPoll",
    (act) => act.attempt(),
  );

/** The same under the act of who only reads. */
const reading = <T>(connection: Connection, work: (handle: Handle) => T): T =>
  connection.read(attemptOf(), () => work(connection.handle));

const made = () => {
  const connection = writing();
  act(connection, (db) => db.run("insert into one (id) values (1)"));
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
        connection.write(attempt, () => undefined);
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
    expect(() => reading(second, () => undefined)).toThrow(AlreadyOpen);
    expect(act(first, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 1 });
  });

  test("a symlink to the file is the same file", () => {
    const processOne = simulatedProcess();
    const first = processOne.open(file, place("write", true));
    act(first, () => undefined);
    const link = join(folder, "link.db");
    symlinkSync(file, link);
    expect(() => reading(processOne.open(link, place("read")), () => undefined)).toThrow(
      AlreadyOpen,
    );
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
      expect(() => reading(processOne.open(file, place("read")), () => undefined)).toThrow(
        AlreadyOpen,
      );
      // The first meets the holder as busy, which is the one answer there is to a lock held by another process.
      expect(() => first.write(shortAttempt(), () => undefined)).toThrow(LockBusy);
    } finally {
      await holder.release();
    }
    expect(act(first, (db) => db.query("select count(*) as n from one").get())).toEqual({ n: 1 });
  });

  /** The version of SQLite that breaks: the one the system of macOS ships. */
  const BREAKING = "3.43.2";

  test(`control on SQLite ${SQLITE_VERSION}, ${process.platform}: a second raw connection that met a busy lock breaks the first on the version that does`, async () => {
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
      `control: SQLite ${SQLITE_VERSION} on ${process.platform}, the first connection broke: ${broke}`,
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
    const result = connection.write(attemptOf(), () => {
      expect(() => connection.hasFile()).toThrow(Nested);
      return "done";
    });
    expect(result).toBe("done");
  });

  test("an act inside an act is Nested, and the first act goes on", () => {
    const connection = writing();
    const result = connection.write(attemptOf(), () => {
      expect(() => connection.write(attemptOf(), () => undefined)).toThrow(Nested);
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

  test("a writer is told that its file was replaced, and its next act opens what lies there", () => {
    const connection = writing();
    act(connection, (db) => db.run("insert into one (id) values (1)"));
    renameSync(file, `${file}.first`);
    new Database(file, { strict: true }).close();
    expect(() => act(connection, () => undefined)).toThrow(FileGone);
    expect(act(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
  });

  test("a connection that fell back to read-only lets the file go, and writes once it can", () => {
    if (process.getuid?.() === 0) return;
    made();
    chmodSync(file, 0o444);
    const connection = writing();
    const insert = () => act(connection, (db) => db.run("insert into one (id) values (2)"));
    expect(insert).toThrow(Unsupported);
    chmodSync(file, 0o600);
    expect(insert).not.toThrow();
  });

  test("a reader reads the file that replaced its own, and says nothing", () => {
    made();
    const reader = simulatedProcess().open(file, place("read"));
    expect(reading(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 1,
    });
    renameSync(file, `${file}.first`);
    const replacement = writing();
    act(replacement, () => undefined);
    replacement.close();
    expect(reading(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
  });

  test("a file replaced between the id before the open and the id after it is opened again, and read", () => {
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
    expect(reading(connection, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
  });

  test("a connection that was not told which file it holds reads the id of the file after its open, and keys by it", () => {
    made();
    const processOne = simulatedProcess({ lookFor: (path) => fileIdOf(path) });
    reading(processOne.open(file, place("read")), () => undefined);
    expect(() => act(processOne.open(file, place("write")), () => undefined)).toThrow(AlreadyOpen);
  });
});

describe("what a connection makes, and what it does not", () => {
  test("a reader makes neither the file nor its folder, and none is an empty queue", () => {
    const missing = join(folder, "not-made", "queue.db");
    const reader = simulatedProcess().open(missing, place("read"));
    expect(reading(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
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
    expect(statSync(dirname(missing)).mode & 0o777).toBe(0o700);
  });

  test("a file with nothing in it is made by the first act of a writer, and read as empty by a reader", () => {
    writeFileSync(file, "");
    const reader = simulatedProcess().open(file, place("read"));
    expect(reading(reader, (db) => db.query("select count(*) as n from one").get())).toEqual({
      n: 0,
    });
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
    expect(() => reading(reader, (db) => db.query("select * from one").get())).toThrow();
    expect(
      new Database(file, { readonly: true }).query("select name from sqlite_master").all(),
    ).toEqual([{ name: "elsewhere" }]);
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
      return connection.write(attempt, () => connection.handle.query("pragma busy_timeout").get());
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
      chmodSync(file, 0o444);
      expect(() => connect(file).hasFile()).toThrow(Unsupported);
      rmSync(file);
      writeFileSync(file, "");
      chmodSync(file, 0o444);
      expect(() => connect(file).hasFile()).toThrow(Unsupported);
    });

    test("a folder that cannot be written is unusable before the file is looked for", () => {
      if (process.getuid?.() === 0) return;
      const looked = looking(undefined);
      chmodSync(folder, 0o500);
      expect(() => connect(file, looked).hasFile()).toThrow(Unsupported);
      expect(looked.looks()).toBe(0);
    });

    test("no folder is no queue", () => {
      expect(connect(join(folder, "none", "queue.db")).hasFile()).toBe(false);
    });

    test("a file that is not a database is unusable, and said as it is", () => {
      writeFileSync(file, "this is not a database, and is long enough to be read as a header");
      expect(() => reading(connect(file), () => undefined)).toThrow(Unsupported);
    });
  },
);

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

test("a folder is made for the queue at 0700 only by a connection that makes it", () => {
  const nested = join(folder, "a", "b", "queue.db");
  mkdirSync(join(folder, "a"));
  const connection = simulatedProcess().open(nested, place("write", true));
  act(connection, () => undefined);
  expect(statSync(dirname(nested)).mode & 0o777).toBe(0o700);
});

describe("what an error of the database says, in one place", () => {
  test.each([
    ["SQLITE_IOERR_VNODE", FileGone],
    ["SQLITE_READONLY_DBMOVED", FileGone],
    ["SQLITE_READONLY", Unsupported],
    ["SQLITE_CANTOPEN", Unsupported],
    ["SQLITE_NOTADB", Unsupported],
  ])("%s is told as a fact", (code, kind) => {
    expect(failureOf(sqliteError(code), "other", NOUN)).toBeInstanceOf(kind);
  });

  // Each carries a code that would be told again as another fact: what was told stays told.
  test("an error that was already told is left as it is, whatever its code and the phase", () => {
    const told = [
      new LockBusy("a"),
      new StrayBusy("b"),
      new FileGone("c"),
      new Unsupported("d"),
    ].map((error) => Object.assign(error, { code: "SQLITE_BUSY" }));
    for (const error of told) {
      expect(failureOf(error, "acquire", NOUN)).toBe(error);
      expect(failureOf(error, "other", NOUN)).toBe(error);
    }
  });

  test("an error with no code of the database is left as it is", () => {
    // The last one is what reading a file of someone else raises inside an act: it says nothing of the database.
    for (const error of [
      new Error("no such table"),
      sqliteError("SQLITE_ERROR"),
      sqliteError("EACCES"),
    ])
      expect(failureOf(error, "other", NOUN)).toBe(error);
  });

  test.each(["SQLITE_BUSY", "SQLITE_BUSY_RECOVERY"])(
    "%s is a lock held while it is acquired, and a stray busy anywhere else",
    (code) => {
      expect(failureOf(sqliteError(code), "acquire", NOUN)).toBeInstanceOf(LockBusy);
      expect(failureOf(sqliteError(code), "other", NOUN)).toBeInstanceOf(StrayBusy);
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

// Windows gives no descriptor to look at for a file that SQLite holds.
describe.skipIf(process.platform === "win32")("a file that is let go is not held", () => {
  test("after many statements, by a close", () => {
    const connection = writing();
    act(connection, manyStatements);
    expect(descriptorsOn(file)).toBeGreaterThan(0);
    connection.close();
    expect(descriptorsOn(file)).toBe(0);
  });

  test.each([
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
        throw sqliteError("EACCES");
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
    const told = failureOf(sqliteError("SQLITE_BUSY"), "other", LEDGER);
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
    chmodSync(file, 0o444);
    expect(() => ledger({ mode: "read", create: false }).hasFile()).toThrow(
      new Unsupported(`${LEDGER} cannot be used (EACCES)`),
    );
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

describe("the lock of an act", () => {
  test.each([
    "insert into one (id) values (1)",
    "update one set id = 2",
    "delete from one",
    "create table two (id integer)",
    "drop table one",
  ])("an act that asked to read is refused `%s`, and the next write act runs it", (statement) => {
    made();
    const connection = writing();
    // Twice: the first act of this connection holds the exclusive lock to make the schema, the second does not.
    const write = () => reading(connection, (db) => db.run(statement));
    expect(write).toThrow(NotWriting);
    expect(write).toThrow(NotWriting);
    expect(() => act(connection, (db) => db.run(statement))).not.toThrow();
  });

  test("a database that refuses a write is not a write made by a read: the two are told apart", () => {
    const connection = writing();
    const refusing = (code: string) => () => {
      throw sqliteError(code);
    };
    // Plain READONLY inside a read act is what SQLite says of a write this program must not have made.
    expect(() => reading(connection, refusing("SQLITE_READONLY"))).toThrow(NotWriting);
    // In a write act the same code is of the file, and so is any other READONLY wherever it is met.
    expect(() => act(connection, refusing("SQLITE_READONLY"))).toThrow(Unsupported);
    expect(() => reading(connection, refusing("SQLITE_READONLY_DIRECTORY"))).toThrow(Unsupported);
  });

  test("a connection that reads refuses a write act", () => {
    made();
    const reader = simulatedProcess().open(file, place("read"));
    expect(() => reader.write(attemptOf(), () => undefined)).toThrow(NotWriting);
  });

  const count = (connection: Connection) =>
    connection.read(attemptOf(), () =>
      connection.handle.query("select count(*) as n from one").get(),
    );

  test("the first act of a writer is exclusive, whatever it asked for: it makes the schema", async () => {
    made();
    const reader = await holdRead(file);
    const connection = writing();
    try {
      expect(() => connection.read(shortAttempt(), () => undefined)).toThrow(LockBusy);
    } finally {
      await reader.release();
    }
    expect(count(connection)).toEqual({ n: 1 });
  });

  test("a first act that fails leaves the schema to be made by the next", () => {
    const connection = writing();
    expect(() =>
      connection.write(attemptOf(), () => {
        throw new Error("the work failed");
      }),
    ).toThrow("the work failed");
    expect(count(connection)).toEqual({ n: 0 });
  });

  test("a read of a made file shares it with a process that reads, a write waits for it", async () => {
    const connection = writing();
    act(connection, () => undefined);
    const reader = await holdRead(file);
    try {
      expect(count(connection)).toEqual({ n: 0 });
      expect(() => connection.write(shortAttempt(), () => undefined)).toThrow(LockBusy);
    } finally {
      await reader.release();
    }
  });

  test(`on ${process.platform}, new readers are refused while a writer waits, until it is served`, async () => {
    const made = new Database(file);
    made.run("create table one (id integer)");
    made.close();
    const reader = await holdRead(file);
    const writer = askWrite(file);
    try {
      await until(() => refusesReaders(file));
      await reader.release();
      expect(await writer.served).toContain("served");
    } finally {
      writer.stop();
      await reader.release();
    }
    expect(refusesReaders(file)).toBe(false);
  });
});
