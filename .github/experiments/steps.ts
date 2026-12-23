// Temporary: what each step of an act on a queue says, one by one (open, begin exclusive, first write), on one
// file, for the design of the write verdict. Printed, never gated. Removed with the other measurements.
import { Database } from "bun:sqlite";
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openDatabase } from "../../src/adapters/database.ts";
import { QUEUE_SCHEMA, QueueStore } from "../../src/adapters/queue-store.ts";

export const say = (label: string, value: unknown) =>
  console.log(`EXP ${label} ${JSON.stringify(value)}`);
export const failure = (error: unknown) =>
  error instanceof Error
    ? {
        class: error.constructor.name,
        message: error.message,
        code: "code" in error ? error.code : undefined,
        errno: "errno" in error ? error.errno : undefined,
      }
    : { thrown: String(error) };

const BUSY_WAIT_MS = 2000;
const FIRST_WRITE = "insert or replace into pass (content, at) values ('w13', 1)";
const SCHEMA_WRITE = "create table if not exists w13 (x)";

/** One step: its result or its error, and the time it took. */
function stepper(label: string) {
  return (name: string, run: () => unknown) => {
    const begin = performance.now();
    try {
      say(`${label}-${name}`, { ok: run() ?? true, ms: Math.round(performance.now() - begin) });
    } catch (error) {
      say(`${label}-${name}`, { ...failure(error), ms: Math.round(performance.now() - begin) });
    }
  };
}

const accessOf = (path: string) => {
  try {
    accessSync(path, constants.W_OK);
    return "ok";
  } catch (error) {
    return failure(error).code;
  }
};

/** Every step of an act on `queue`, each apart: a raw connection, a read only one, `openDatabase`, `QueueStore`. */
export function stepsOn(label: string, queue: string) {
  const step = stepper(label);
  say(`${label}-access`, { folder: accessOf(dirname(queue)), file: accessOf(queue) });

  let raw: Database | undefined;
  step("raw-open-readwrite", () => {
    raw = new Database(queue, { readwrite: true, strict: true });
    return "opened";
  });
  step("raw-busy-timeout", () => raw?.run(`pragma busy_timeout = ${BUSY_WAIT_MS}`));
  step("raw-begin-exclusive", () => raw?.run("begin exclusive"));
  step("raw-first-write", () => raw?.run(FIRST_WRITE));
  step("raw-schema-write", () => raw?.run(SCHEMA_WRITE));
  step("raw-commit", () => raw?.run("commit"));
  raw?.close();

  let readOnly: Database | undefined;
  step("readonly-open", () => {
    readOnly = new Database(queue, { readonly: true, strict: true });
    return "opened";
  });
  step("readonly-begin-exclusive", () => readOnly?.run("begin exclusive"));
  step("readonly-first-write", () => readOnly?.run(FIRST_WRITE));
  readOnly?.close();

  for (const create of [false, true]) {
    let db: Database | undefined;
    const name = `openDatabase-create-${create}`;
    step(name, () => {
      db = openDatabase(queue, QUEUE_SCHEMA, { create, wait: BUSY_WAIT_MS });
      return db === undefined ? "no queue" : "opened";
    });
    step(`${name}-first-write`, () => db?.run(FIRST_WRITE));
    db?.close();
  }

  let store: QueueStore | undefined;
  step("QueueStore-construct", () => {
    store = new QueueStore(queue, { wait: BUSY_WAIT_MS });
    return "constructed";
  });
  step("QueueStore-upgrade", () => store?.upgrade());
  step("QueueStore-savePass-transaction", () =>
    store?.transaction(() => store?.savePass("w13", 1)),
  );
  store?.close();
}

const queueIn = (folder: string) => {
  const queue = join(folder, "queue.db");
  const maker = new QueueStore(queue);
  maker.upgrade();
  maker.close();
  return queue;
};

const newFolder = () => mkdtempSync(join(tmpdir(), "menisk-w13-"));

/** Read only folders and files, made as the system makes them: modes on POSIX, a denied write on Windows. */
function refuse(path: string, mode: number) {
  if (process.platform === "win32") {
    const denied = Bun.spawnSync(["icacls", path, "/deny", "*S-1-1-0:(WD,AD)"], { stdout: "pipe" });
    say("w13-icacls", { path: "<denied>", exit: denied.exitCode });
  } else chmodSync(path, mode);
}

/** The cases that need no holder, the same on every system. */
export function measureRefusals() {
  const folderCase = newFolder();
  const queue = queueIn(folderCase);
  refuse(folderCase, 0o555);
  stepsOn("w13-readonly-folder-with-queue", queue);

  const empty = newFolder();
  refuse(empty, 0o555);
  stepsOn("w13-readonly-folder-no-file", join(empty, "queue.db"));

  const fileCase = newFolder();
  const readOnlyFile = queueIn(fileCase);
  refuse(readOnlyFile, 0o444);
  stepsOn("w13-readonly-file", readOnlyFile);

  const parent = newFolder();
  refuse(parent, 0o555);
  const missing = join(parent, "home", "queue.db");
  const step = stepper("w13-readonly-parent-mkdir");
  step("mkdir", () => mkdirSync(dirname(missing), { recursive: true, mode: 0o700 }));
  const emptyFile = join(newFolder(), "empty.db");
  writeFileSync(emptyFile, "");
  stepsOn("w13-empty-file-free", emptyFile);
  say("w13-platform", {
    platform: process.platform,
    bun: Bun.version,
    root: process.getuid?.() === 0,
  });
}

if (import.meta.main) measureRefusals();
