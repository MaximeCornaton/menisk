// Temporary: the measurements W6 and W7 (what a write does on a queue another process holds) and the diagnosis of a
// starter that does not leave after its command ended. Printed, never gated. Removed in the commit that closes the
// measurements.
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../src/adapters/database.ts";
import { launch } from "../../src/adapters/processes.ts";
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

const GENERIC_READ = 0x80000000;
const SHARE_READ = 0x1;
const OPEN_EXISTING = 3;
const HOLD_MS = 120_000;
const STEP_LIMIT_MS = 12_000;
const BUSY_WAIT_MS = 2000;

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
const exclusiveHolder = (
  queue: string,
) => `const db = new Database(${JSON.stringify(queue)}, { readwrite: true, strict: true });
db.run("begin exclusive");
db.run("create table if not exists held (x)");
console.log("ready");
await Bun.sleep(${HOLD_MS});`;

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
      const source = holderName === "read-share-read" ? readHolder(queue) : exclusiveHolder(queue);
      const { holder, said } = await holding(source);
      say(`w7-${holderName}-${kind}-holder`, { said });
      writes(`w7-${holderName}-${kind}`, queue);
      holder.kill();
    }
  }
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

const [mode, variant, where] = process.argv.slice(2);
if (mode === "starter" && variant !== undefined && where !== undefined) {
  await starter(variant, where);
} else {
  try {
    await measureWrites();
  } catch (error) {
    say("w7-failed", failure(error));
  }
  await measureStarters();
}
