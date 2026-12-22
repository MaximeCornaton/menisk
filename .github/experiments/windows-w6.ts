// Temporary: the measurements W6 (what a write does on a queue another process holds) and the time of each step of
// the priority test. Printed, never gated. Removed in the next commit.
import { Database } from "bun:sqlite";
import { closeSync, mkdtempSync, openSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../src/adapters/database.ts";
import { QUEUE_SCHEMA, QueueStore } from "../../src/adapters/queue-store.ts";

const say = (label: string, value: unknown) => console.log(`EXP ${label} ${JSON.stringify(value)}`);
const failure = (error: unknown) =>
  error instanceof Error
    ? {
        class: error.constructor.name,
        message: error.message,
        code: "code" in error ? error.code : undefined,
        errno: "errno" in error ? error.errno : undefined,
      }
    : { thrown: String(error) };
const attempt = (label: string, run: () => unknown) => {
  try {
    say(label, { ok: run() ?? true });
  } catch (error) {
    say(label, failure(error));
  }
};

const GENERIC_READ = 0x80000000;
const SHARE_READ = 0x1;
const OPEN_EXISTING = 3;
const HOLD_MS = 120_000;
const STEP_LIMIT_MS = 30_000;

async function holding(source: string) {
  const holder = Bun.spawn([process.execPath, "-e", source], { stdout: "pipe" });
  const said = new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim();
  return { holder, said };
}

const queueIn = (folder: string) => {
  const queue = join(folder, "queue.db");
  const maker = new QueueStore(queue);
  maker.upgrade();
  maker.close();
  return queue;
};

try {
  // 1. A holder that opened queue.db for reading, sharing reads only (what W5 used).
  {
    const queue = queueIn(mkdtempSync(join(tmpdir(), "menisk-w6a-")));
    const { holder, said } = await holding(`import { dlopen, FFIType, ptr } from "bun:ffi";
const { symbols: k } = dlopen("kernel32.dll", { CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64], returns: FFIType.u64 } });
const name = new Uint8Array(Buffer.from(${JSON.stringify(`${queue}\0`)}, "utf16le"));
console.log("ready " + k.CreateFileW(ptr(name), ${GENERIC_READ}, ${SHARE_READ}, null, ${OPEN_EXISTING}, 0, 0n));
await Bun.sleep(${HOLD_MS});`);
    say("w6-holder-read-share-read", { said });
    attempt("w6-1-fs-open-r+-of-the-held-file (the probe of the branch)", () =>
      closeSync(openSync(queue, "r+")),
    );
    attempt("w6-1-sqlite-open-readwrite-create-false-then-exclusive-write", () => {
      const db = new Database(queue, { readwrite: true, create: false, strict: true });
      try {
        db.run("pragma busy_timeout = 1000");
        db.transaction(() => db.run("create table if not exists w6 (x)")).exclusive();
        return "wrote";
      } finally {
        db.close();
      }
    });
    attempt("w6-1-openDatabase-create-true-with-its-exclusive-write", () => {
      const db = openDatabase(queue, QUEUE_SCHEMA);
      db.close();
      return "opened";
    });
    attempt("w6-1-openDatabase-create-false-current-path", () => {
      const db = openDatabase(queue, QUEUE_SCHEMA, { create: false });
      db?.close();
      return db ? "opened" : "undefined";
    });
    attempt("w6-1-QueueStore-create-true-upgrade", () => {
      const store = new QueueStore(queue);
      try {
        store.upgrade();
        return "upgraded";
      } finally {
        store.close();
      }
    });
    attempt("w6-1-sqlite-open-readonly-reads-the-held-file", () => {
      const db = new Database(queue, { readonly: true });
      try {
        return db.query("select count(*) as n from sqlite_master").get();
      } finally {
        db.close();
      }
    });
    holder.kill();
  }

  // 2. A holder that is another SQLite connection inside an open exclusive transaction.
  {
    const queue = queueIn(mkdtempSync(join(tmpdir(), "menisk-w6b-")));
    const { holder, said } = await holding(`import { Database } from "bun:sqlite";
const db = new Database(${JSON.stringify(queue)}, { readwrite: true, strict: true });
db.run("begin exclusive");
console.log("ready");
await Bun.sleep(${HOLD_MS});`);
    say("w6-holder-exclusive-transaction", { said });
    attempt("w6-2-openDatabase-create-true", () => {
      const db = openDatabase(queue, QUEUE_SCHEMA, { create: true, wait: 500 });
      db?.close();
      return "opened";
    });
    attempt("w6-2-openDatabase-create-false", () => {
      const db = openDatabase(queue, QUEUE_SCHEMA, { create: false, wait: 500 });
      db?.close();
      return db ? "opened" : "undefined";
    });
    attempt("w6-2-QueueStore-create-true-upgrade", () => {
      const store = new QueueStore(queue, { wait: 500 });
      try {
        store.upgrade();
        return "upgraded";
      } finally {
        store.close();
      }
    });
    holder.kill();
  }
} catch (error) {
  say("w6-failed", failure(error));
}

// 3. The steps of the priority test, each timed from the outside, twice (cold, then warm).
for (const round of ["cold", "warm"]) {
  const folder = mkdtempSync(join(tmpdir(), "menisk-w6p-"));
  const begin = performance.now();
  const at = () => Math.round(performance.now() - begin);
  const starter = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      join(import.meta.dir, "../../tests/adapters/launch-priority.ts"),
      folder,
      "10",
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  say(`w6-priority-${round}-starter`, { pid: starter.pid, at: at() });
  const seen = new Set<string>();
  let exited: number | undefined;
  void starter.exited.then((code) => {
    exited = at();
    say(`w6-priority-${round}-starter-exited`, { code, at: exited });
  });
  while (at() < STEP_LIMIT_MS && exited === undefined) {
    for (const name of readdirSync(folder)) {
      if (!seen.has(name)) {
        seen.add(name);
        say(`w6-priority-${round}-file`, { name, at: at() });
      }
    }
    await Bun.sleep(5);
  }
  const left = Bun.spawnSync([
    "powershell",
    "-NoProfile",
    "-Command",
    "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'report-priority|launch-priority' } | ForEach-Object { \"$($_.ProcessId) parent=$($_.ParentProcessId) $($_.Name)\" }",
  ]);
  say(`w6-priority-${round}-left-after`, {
    at: at(),
    files: readdirSync(folder),
    left: new TextDecoder().decode(left.stdout).trim().split(/\r?\n/).filter(Boolean),
  });
  if (exited === undefined) starter.kill();
}
