// Temporary: the measurements W6 and W7 (what a write does on a queue another process holds) and the diagnosis of a
// starter that does not leave after its command ended. Printed, never gated. Removed in the commit that closes the
// measurements.
import { dlopen, FFIType, ptr } from "bun:ffi";
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDatabase } from "../../src/adapters/database.ts";
import { launch } from "../../src/adapters/processes.ts";
import { QUEUE_SCHEMA, QueueStore } from "../../src/adapters/queue-store.ts";
import { failure, measureRefusals, say, stepsOn } from "./steps.ts";

const GENERIC_READ = 0x80000000;
const SHARE_READ = 0x1;
const OPEN_EXISTING = 3;
const HOLD_MS = 120_000;
const POLL_MS = 50;
const HOLDER_BEAT_MS = 100;
const PROBE_PAUSES_MS = [0, 1000, 5000];
const STEP_LIMIT_MS = 12_000;
const BUSY_WAIT_MS = 2000;

/** A process that holds a file and says `expected` once it does; anything else is said loudly, with its errors. */
async function holding(source: string, expected: RegExp) {
  const holder = Bun.spawn([process.execPath, "-e", source], { stdout: "pipe", stderr: "pipe" });
  const said = new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim();
  if (!expected.test(said)) {
    const errors = await new Response(holder.stderr).text();
    holder.kill();
    throw new Error(`the holder said ${JSON.stringify(said)}, not ${expected}: ${errors.trim()}`);
  }
  return { holder, said };
}

const queueIn = (folder: string) => {
  const queue = join(folder, "queue.db");
  const maker = new QueueStore(queue);
  maker.upgrade();
  maker.close();
  return queue;
};

/** What the writes of W7 try on one file: through `openDatabase`, and through `QueueStore`. */
function writes(label: string, queue: string) {
  const timed = (name: string, run: () => unknown) => {
    const begin = performance.now();
    try {
      const ok = run();
      say(`${label}-${name}`, { ok: ok ?? true, ms: Math.round(performance.now() - begin) });
    } catch (error) {
      say(`${label}-${name}`, { ...failure(error), ms: Math.round(performance.now() - begin) });
    }
  };
  timed("openDatabase-then-insert", () => {
    const db = openDatabase(queue, QUEUE_SCHEMA, { create: true, wait: BUSY_WAIT_MS });
    try {
      say(`${label}-openDatabase-pragmas`, {
        busyTimeout: db?.query("pragma busy_timeout").get(),
        journalMode: db?.query("pragma journal_mode").get(),
      });
      db?.run("insert or replace into pass (content, at) values ('w7', 1)");
      return "inserted";
    } finally {
      db?.close();
    }
  });
  timed("QueueStore-upgrade-then-savePass", () => {
    const store = new QueueStore(queue, { wait: BUSY_WAIT_MS });
    try {
      store.upgrade();
      store.transaction(() => store.savePass("w7", 1));
      return "saved";
    } finally {
      store.close();
    }
  });
}

const readHolder = (queue: string) => `import { dlopen, FFIType, ptr } from "bun:ffi";
const { symbols: k } = dlopen("kernel32.dll", { CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64], returns: FFIType.u64 } });
const name = new Uint8Array(Buffer.from(${JSON.stringify(`${queue}\0`)}, "utf16le"));
console.log("ready " + k.CreateFileW(ptr(name), ${GENERIC_READ}, ${SHARE_READ}, null, ${OPEN_EXISTING}, 0, 0n));
await Bun.sleep(${HOLD_MS});`;
/** Holds the Database and its statement on globalThis, and logs to a file, every beat, whether it is in a transaction. */
const exclusiveHolder = (queue: string, log: string) => `import { Database } from "bun:sqlite";
import { appendFileSync } from "node:fs";
globalThis.db = new Database(${JSON.stringify(queue)}, { readwrite: true, strict: true });
globalThis.begin = globalThis.db.query("begin exclusive");
globalThis.begin.run();
globalThis.db.run("create table if not exists held (x)");
const weak = new WeakRef(globalThis.db);
const begin = performance.now();
const beat = () => appendFileSync(${JSON.stringify(log)}, [Math.round(performance.now() - begin), globalThis.db.inTransaction, weak.deref() !== undefined].join(" ") + "\\n");
appendFileSync(${JSON.stringify(log)}, "bun " + Bun.version + "\\n");
beat();
console.log("ready");
const timer = setInterval(() => { Bun.gc(true); beat(); }, ${HOLDER_BEAT_MS});
await Bun.sleep(${HOLD_MS});
clearInterval(timer);`;

/** A queue whose schema exists, and a file that is empty, so that the first open must write the schema. */
function filesIn(folder: string) {
  const ready = queueIn(folder);
  const empty = join(folder, "empty.db");
  writeFileSync(empty, "");
  return { ready, empty };
}

async function measureWrites() {
  for (const holderName of ["read-share-read", "exclusive-transaction"]) {
    for (const kind of ["schema-exists", "needs-schema-write"] as const) {
      const folder = mkdtempSync(join(tmpdir(), "menisk-w7-"));
      const files = filesIn(folder);
      const queue = kind === "schema-exists" ? files.ready : files.empty;
      try {
        const { holder, said } =
          holderName === "read-share-read"
            ? await holding(readHolder(queue), /^ready \d+$/)
            : await holding(exclusiveHolder(queue, `${queue}.holder.log`), /^ready$/);
        say(`w7-${holderName}-${kind}-holder`, { said });
        writes(`w7-${holderName}-${kind}`, queue);
        holder.kill();
      } catch (error) {
        say(`w7-${holderName}-${kind}-failed`, failure(error));
      }
    }
  }
}

const BEGIN_PROBE_SOURCE = (queue: string) => `import { Database } from "bun:sqlite";
const db = new Database(${JSON.stringify(queue)}, { readwrite: true, strict: true });
db.run("pragma busy_timeout = 0");
try {
  db.run("begin immediate");
  console.log("begin immediate: ok, journal " + JSON.stringify(db.query("pragma journal_mode").get()));
} catch (error) {
  console.log("begin immediate: " + error.code + " " + error.message);
}`;

/** A third process that tries `begin immediate` with no wait: it says SQLITE_BUSY when the holder really holds. */
async function beginProbe(queue: string) {
  const probe = Bun.spawn([process.execPath, "-e", BEGIN_PROBE_SOURCE(queue)], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = (await new Response(probe.stdout).text()).trim();
  const errors = (await new Response(probe.stderr).text()).trim();
  return { out, errors };
}

const { u32, u64 } = FFIType;
const { symbols: nt } = dlopen("ntdll.dll", {
  NtOpenFile: { args: [FFIType.ptr, u32, FFIType.ptr, FFIType.ptr, u32, u32], returns: u32 },
});
const { symbols: kernel } = dlopen("kernel32.dll", {
  CloseHandle: { args: [u64], returns: FFIType.i32 },
});
const FILE_WRITE_DATA = 0x2;
const SHARE_ALL = 0x7;
const FILE_NON_DIRECTORY_FILE = 0x40;
const OBJ_CASE_INSENSITIVE = 0x40;
const OBJECT_ATTRIBUTES_SIZE = 48;
const UNICODE_STRING_SIZE = 16;
const IO_STATUS_BLOCK_SIZE = 16;

/** The NTSTATUS of an open for writing, in hex: one buffer holds OBJECT_ATTRIBUTES, UNICODE_STRING and the name. */
function ntWriteStatus(path: string) {
  const name = Buffer.from(`\\??\\${path}`, "utf16le");
  const block = new ArrayBuffer(
    OBJECT_ATTRIBUTES_SIZE + UNICODE_STRING_SIZE + IO_STATUS_BLOCK_SIZE + 8 + name.length,
  );
  const bytes = new Uint8Array(block);
  const view = new DataView(block);
  const unicodeAt = OBJECT_ATTRIBUTES_SIZE;
  const statusAt = unicodeAt + UNICODE_STRING_SIZE;
  const handleAt = statusAt + IO_STATUS_BLOCK_SIZE;
  const nameAt = handleAt + 8;
  bytes.set(name, nameAt);
  const base = BigInt(ptr(bytes));
  view.setUint16(unicodeAt, name.length, true);
  view.setUint16(unicodeAt + 2, name.length, true);
  view.setBigUint64(unicodeAt + 8, base + BigInt(nameAt), true);
  view.setUint32(0, OBJECT_ATTRIBUTES_SIZE, true);
  view.setBigUint64(16, base + BigInt(unicodeAt), true);
  view.setUint32(24, OBJ_CASE_INSENSITIVE, true);
  const status = nt.NtOpenFile(
    ptr(bytes, handleAt),
    FILE_WRITE_DATA,
    ptr(bytes),
    ptr(bytes, statusAt),
    SHARE_ALL,
    FILE_NON_DIRECTORY_FILE,
  );
  const handle = view.getBigUint64(handleAt, true);
  if (handle !== 0n) kernel.CloseHandle(handle);
  return `0x${status.toString(16)}`;
}

const processExists = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Waits until a killed process is gone, by its pid, so that a "free" row is measured on a file nobody holds. */
async function gone(pid: number) {
  while (processExists(pid)) await Bun.sleep(POLL_MS);
}

/** What a writer knows of its file before it writes: the path as SQLite is given it, and whether the file exists. */
function aboutFile(label: string, queue: string) {
  say(`${label}-file`, {
    pid: process.pid,
    resolved: resolve(queue),
    existed: existsSync(queue),
    bytes: existsSync(queue) ? statSync(queue).size : null,
    waitAsked: BUSY_WAIT_MS,
  });
}

/** The writes of W7 in a fresh process, as the parent of the holder would not do them. */
async function freshWrites(label: string, queue: string) {
  const writer = Bun.spawn([process.execPath, import.meta.path, "writer", label, queue], {
    stdout: "inherit",
    stderr: "inherit",
  });
  await writer.exited;
}

/** The log of the holder, summed up: its first line, how many beats, and each change of what it said. */
function holderLog(queue: string) {
  const [first, ...beats] = readFileSync(`${queue}.holder.log`, "utf8").trim().split("\n");
  const changes = beats.filter(
    (line, at) =>
      at === 0 ||
      line.split(" ").slice(1).join(" ") !== beats[at - 1]?.split(" ").slice(1).join(" "),
  );
  return { first, beats: beats.length, last: beats.at(-1), changes };
}

/** The settling measure: a holder that is watched, probes with no write between, then the writes, then the probe. */
async function measureSettling() {
  const folder = mkdtempSync(join(tmpdir(), "menisk-w7-settle-"));
  const files = filesIn(folder);
  say("w7-settle-bun", { version: Bun.version });
  const { holder } = await holding(
    exclusiveHolder(files.ready, `${files.ready}.holder.log`),
    /^ready$/,
  );
  for (const pause of PROBE_PAUSES_MS) {
    await Bun.sleep(pause);
    say(`w7-settle-probe-after-${pause}ms`, await beginProbe(files.ready));
  }
  await freshWrites("w7-settle-fresh", files.ready);
  say("w7-settle-probe-after-writes", await beginProbe(files.ready));
  say("w7-settle-holder-log", holderLog(files.ready));
  holder.kill();
  await gone(holder.pid);
}

/** One holder, three questions in order: is it held, what do the writes say in a fresh process and here, is it still held. */
async function measureOneHolder() {
  const folder = mkdtempSync(join(tmpdir(), "menisk-w7-one-"));
  const files = filesIn(folder);
  const { holder } = await holding(
    exclusiveHolder(files.ready, `${files.ready}.holder.log`),
    /^ready$/,
  );
  say("w7-one-holder-probe-before", await beginProbe(files.ready));
  await freshWrites("w7-one-fresh", files.ready);
  say("w7-one-holder-probe-between", await beginProbe(files.ready));
  aboutFile("w7-one-here", files.ready);
  writes("w7-one-here", files.ready);
  say("w7-one-holder-probe-after", await beginProbe(files.ready));
  holder.kill();
  await gone(holder.pid);
  say("w7-one-holder-gone", { alive: processExists(holder.pid) });
  say("w7-one-probe-free", await beginProbe(files.ready));
  say("w7-one-ntopenfile-free", { status: ntWriteStatus(files.ready) });
}

/** The steps of an act, each apart, on a file held in three ways, and on the cases that need no holder. */
async function measureSteps() {
  measureRefusals();
  const folder = mkdtempSync(join(tmpdir(), "menisk-w13-held-"));
  const files = filesIn(folder);
  const reading = await holding(readHolder(files.ready), /^ready \d+$/);
  stepsOn("w13-read-share-holder-queue", files.ready);
  reading.holder.kill();
  await gone(reading.holder.pid);
  const readingEmpty = await holding(readHolder(files.empty), /^ready \d+$/);
  stepsOn("w13-read-share-holder-empty-file", files.empty);
  readingEmpty.holder.kill();
  await gone(readingEmpty.holder.pid);
  const log = `${files.ready}.holder.log`;
  const exclusive = await holding(exclusiveHolder(files.ready, log), /^ready$/);
  stepsOn("w13-exclusive-holder-queue", files.ready);
  exclusive.holder.kill();
  await gone(exclusive.holder.pid);
}

/** W7 settled: is the exclusive holder holding, and what NtOpenFile says of a held file, empty or not. */
async function measureHeld() {
  const folder = mkdtempSync(join(tmpdir(), "menisk-w7-held-"));
  const files = filesIn(folder);
  say("w7-probe-control-no-holder", await beginProbe(files.ready));
  const exclusive = await holding(
    exclusiveHolder(files.ready, `${files.ready}.holder.log`),
    /^ready$/,
  );
  say("w7-probe-exclusive-holder", await beginProbe(files.ready));
  exclusive.holder.kill();
  const reading = await holding(readHolder(files.empty), /^ready \d+$/);
  say("w7-ntopenfile-empty-file-held-share-read", { status: ntWriteStatus(files.empty) });
  reading.holder.kill();
  await gone(reading.holder.pid);
  say("w7-ntopenfile-empty-file-free", { status: ntWriteStatus(files.empty) });
  say("w7-ntopenfile-queue-free", { status: ntWriteStatus(files.ready) });
}

/** The starter of the priority test, with one thing varied; marks go to a file, since its output is ignored. */
async function starter(variant: string, folder: string) {
  const begin = performance.now();
  const mark = (name: string) =>
    appendFileSync(join(folder, "marks"), `${name} ${Math.round(performance.now() - begin)}\n`);
  process.on("exit", () => mark("exit-event"));
  const report = join(import.meta.dir, "../../tests/adapters/report-priority.ts");
  const grandchild = variant.endsWith("short") ? [] : [join(folder, "below")];
  const command = [
    process.execPath,
    "--no-env-file",
    report,
    join(folder, "command"),
    ...grandchild,
  ];
  const stdio = variant.startsWith("ignore")
    ? (["ignore", "ignore", "ignore"] as const)
    : variant.startsWith("pipe")
      ? (["inherit", "pipe", "pipe"] as const)
      : (["inherit", "inherit", "inherit"] as const);
  mark("start");
  const child = variant.startsWith("launch")
    ? launch(command, process.env, 10)
    : Bun.spawn(command, { stdio: [...stdio], env: process.env });
  if (variant.startsWith("unref")) child.unref();
  mark("spawned");
  const code = await child.exited;
  mark(`exited-resolved-${code}`);
  mark("before-process-exit");
  process.exit(code);
}

const VARIANTS: Record<string, string> = {
  "launch-with-grandchild":
    "launch as the product does (unref, inherit), a command that starts one",
  "launch-short": "launch, a command that starts nothing",
  "unref-inherit-grandchild": "Bun.spawn inherit, unref, no priority lowering",
  "noref-inherit-grandchild": "Bun.spawn inherit, no unref",
  "ignore-grandchild": "stdio ignore, no unref",
  "pipe-grandchild": "stdio pipe, no unref",
};

async function measureStarters() {
  for (const [variant, what] of Object.entries(VARIANTS)) {
    const folder = mkdtempSync(join(tmpdir(), "menisk-w6p-"));
    const begin = performance.now();
    const at = () => Math.round(performance.now() - begin);
    const run = Bun.spawn(
      [process.execPath, "--no-env-file", import.meta.path, "starter", variant, folder],
      {
        stdout: "ignore",
        stderr: "inherit",
      },
    );
    let exited: number | undefined;
    void run.exited.then(() => {
      exited = at();
    });
    while (at() < STEP_LIMIT_MS && exited === undefined) await Bun.sleep(20);
    const children = Bun.spawnSync([
      "powershell",
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${run.pid} } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`,
    ]);
    const marks = readFileSync(join(folder, "marks"), "utf8").trim().split(/\r?\n/);
    say(`w6-starter-${variant}`, {
      what,
      leftAfterMs: exited ?? `still alive at ${at()}`,
      marks,
      files: readdirSync(folder).filter((name) => name !== "marks"),
      childrenOfTheStarter: new TextDecoder()
        .decode(children.stdout)
        .trim()
        .split(/\r?\n/)
        .filter(Boolean),
    });
    if (exited === undefined) run.kill();
  }
}

/**
 * The mutation of the unref fix, on a copy of the source: `launch` unreferences its command again, and its test must
 * go red there (and stay green on a copy that is not mutated). Nothing of it is written to the repository.
 */
async function measureUnrefMutation() {
  const root = join(import.meta.dir, "../..");
  const TESTS = ["launch.test.ts", "launch-priority.ts", "report-priority.ts"];
  const SPAWN =
    'return Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"], env });';
  const BACK =
    'const child = Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"], env }); child.unref(); return child;';
  for (const mutated of [false, true]) {
    const copy = mkdtempSync(join(tmpdir(), "menisk-mutation-"));
    cpSync(join(root, "src"), join(copy, "src"), { recursive: true });
    mkdirSync(join(copy, "tests", "adapters"), { recursive: true });
    for (const name of TESTS) {
      copyFileSync(join(root, "tests", "adapters", name), join(copy, "tests", "adapters", name));
    }
    copyFileSync(join(root, "package.json"), join(copy, "package.json"));
    if (mutated) {
      const file = join(copy, "src", "adapters", "processes.ts");
      const source = readFileSync(file, "utf8");
      if (!source.includes(SPAWN)) throw new Error("the line of launch to mutate was not found");
      writeFileSync(file, source.replace(SPAWN, BACK));
    }
    const run = Bun.spawn([process.execPath, "test", "tests/adapters/launch.test.ts"], {
      cwd: copy,
      stdout: "pipe",
      stderr: "pipe",
    });
    const code = await run.exited;
    const out = `${await new Response(run.stdout).text()}${await new Response(run.stderr).text()}`;
    say(`w6-unref-mutation-${mutated ? "mutated" : "control"}`, {
      exit: code,
      lines: out
        .split(/\r?\n/)
        .filter((line) => /\((pass|fail)\)|^ *\d+ (pass|fail)$/.test(line))
        .slice(0, 6),
    });
  }
}

const [mode, variant, where] = process.argv.slice(2);
if (mode === "starter" && variant !== undefined && where !== undefined) {
  await starter(variant, where);
} else if (mode === "writer" && variant !== undefined && where !== undefined) {
  aboutFile(variant, where);
  writes(variant, where);
} else {
  try {
    await measureSteps();
  } catch (error) {
    say("w13-failed", failure(error));
  }
  try {
    await measureSettling();
  } catch (error) {
    say("w7-settle-failed", failure(error));
  }
  try {
    await measureOneHolder();
  } catch (error) {
    say("w7-one-failed", failure(error));
  }
  try {
    await measureHeld();
  } catch (error) {
    say("w7-held-failed", failure(error));
  }
  try {
    await measureWrites();
  } catch (error) {
    say("w7-failed", failure(error));
  }
  await measureStarters();
  try {
    await measureUnrefMutation();
  } catch (error) {
    say("w6-unref-mutation-failed", failure(error));
  }
}
