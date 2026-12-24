// Temporary: what Windows says of a path that may or may not be written or read, read before the table of the
// write verdict is written. Printed, never gated. Removed in the commit that closes the measure.

import { dlopen, FFIType, ptr } from "bun:ffi";
import { Database } from "bun:sqlite";
import {
  accessSync,
  closeSync,
  constants,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connections } from "../../src/adapters/connections.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { parseJson } from "../../src/domain/json.ts";
import { dayOf, fileOf, WAIT_RECORD_FOLDER } from "../../src/domain/wait-record.ts";

const { u32, u64, i32 } = FFIType;
const { symbols: ntdll } = dlopen("ntdll.dll", {
  RtlDosPathNameToNtPathName_U_WithStatus: {
    args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: u32,
  },
  RtlFreeUnicodeString: { args: [FFIType.ptr], returns: FFIType.void },
  NtOpenFile: { args: [FFIType.ptr, u32, FFIType.ptr, FFIType.ptr, u32, u32], returns: u32 },
});
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  CloseHandle: { args: [u64], returns: i32 },
});

const FILE_WRITE_DATA = 0x2;
const SHARE_ALL = 0x7;
const OPTIONS = { none: 0, folder: 0x1, file: 0x40 };
const OBJ_CASE_INSENSITIVE = 0x40;
const OBJECT_ATTRIBUTES_SIZE = 48;
const UNICODE_STRING_SIZE = 16;
const IO_STATUS_BLOCK_SIZE = 16;
const HANDLE_SIZE = 8;
const GENERIC_READ = 0x80000000;
const SHARE_READ = 0x1;
const OPEN_EXISTING = 3;
const HOLD_MS = 60_000;
const LONG_SEGMENT = "x".repeat(100);

const say = (name: string, value: unknown) => console.log(`EXP ${name} ${JSON.stringify(value)}`);

function attempt(act: () => unknown): string {
  try {
    act();
    return "ok";
  } catch (error) {
    if (!(error instanceof Error)) return String(error);
    const cause =
      error.cause instanceof Error && "code" in error.cause ? ` <${error.cause.code}>` : "";
    return `${"code" in error ? error.code : error.name}: ${error.message}${cause}`;
  }
}

/** The NTSTATUS, in hex, of an open for FILE_WRITE_DATA with these options. */
function openStatus(path: string, options: number): string {
  const dos = Buffer.from(`${path}\0`, "utf16le");
  const block = new ArrayBuffer(
    OBJECT_ATTRIBUTES_SIZE + UNICODE_STRING_SIZE + IO_STATUS_BLOCK_SIZE + HANDLE_SIZE,
  );
  const bytes = new Uint8Array(block);
  const view = new DataView(block);
  const nameAt = OBJECT_ATTRIBUTES_SIZE;
  const statusAt = nameAt + UNICODE_STRING_SIZE;
  const handleAt = statusAt + IO_STATUS_BLOCK_SIZE;
  const name = bytes.subarray(nameAt, statusAt);
  const converted = ntdll.RtlDosPathNameToNtPathName_U_WithStatus(ptr(dos), ptr(name), null, null);
  if (converted !== 0) return `path 0x${converted.toString(16)}`;
  try {
    view.setUint32(0, OBJECT_ATTRIBUTES_SIZE, true);
    view.setBigUint64(16, BigInt(ptr(bytes)) + BigInt(nameAt), true);
    view.setUint32(24, OBJ_CASE_INSENSITIVE, true);
    const status = ntdll.NtOpenFile(
      ptr(bytes, handleAt),
      FILE_WRITE_DATA,
      ptr(bytes),
      ptr(bytes, statusAt),
      SHARE_ALL,
      options,
    );
    const handle = view.getBigUint64(handleAt, true);
    if (handle !== 0n) kernel32.CloseHandle(handle);
    return `0x${status.toString(16)}`;
  } finally {
    ntdll.RtlFreeUnicodeString(ptr(name));
  }
}

/** What this process is told of a path, by the system and by the calls the product makes. */
function observe(path: string) {
  return {
    ntNone: openStatus(path, OPTIONS.none),
    ntFolder: openStatus(path, OPTIONS.folder),
    ntFile: openStatus(path, OPTIONS.file),
    stat: attempt(() => statSync(path)),
    realpath: attempt(() => realpathSync(path)),
    access: attempt(() => accessSync(path, constants.W_OK)),
    read: attempt(() => readFileSync(path)),
    list: attempt(() => readdirSync(path)),
    write: attempt(() => closeSync(openSync(path, "r+"))),
    createInside: attempt(() => {
      const made = join(path, "made.probe");
      writeFileSync(made, "", { flag: "wx" });
      unlinkSync(made);
    }),
    sqlite: attempt(() => {
      const db = new Database(path, { readwrite: true });
      try {
        db.run("begin exclusive");
        db.run("create table if not exists measured (x)");
        db.run("rollback");
      } finally {
        db.close();
      }
    }),
  };
}

function freshly(path: string): unknown {
  const run = Bun.spawnSync([process.execPath, import.meta.path, "observe", path], {
    stderr: "pipe",
  });
  return run.success ? parseJson(run.stdout.toString()) : run.stderr.toString();
}

/** The same path as the process that made it is told, and as a process that did not. */
function measure(name: string, path: string) {
  say(`${name}-maker`, observe(path));
  say(`${name}-fresh`, freshly(path));
}

function icacls(...args: string[]) {
  const run = Bun.spawnSync(["icacls", ...args]);
  if (!run.success) say("icacls-failed", { args, said: run.stderr.toString() });
}

/** A folder with a file in it, both its own to each case. */
function made(root: string, name: string) {
  const folder = join(root, name);
  mkdirSync(folder);
  const file = join(folder, "queue.db");
  writeFileSync(file, "");
  return { folder, file };
}

function refusals(root: string) {
  const free = made(root, "free");
  measure("free-folder", free.folder);
  measure("free-file", free.file);
  measure("missing-file", join(free.folder, "absent.db"));
  measure("missing-folder", join(root, "absent", "queue.db"));
  measure("through-a-file", join(free.file, "child"));

  const denied = [
    { name: "folder-denied-wd-ad", of: "folder", rights: "(WD,AD)" },
    { name: "folder-denied-ad", of: "folder", rights: "(AD)" },
    { name: "folder-denied-wd", of: "folder", rights: "(WD)" },
    { name: "folder-denied-rd", of: "folder", rights: "(RD)" },
    { name: "file-denied-w", of: "file", rights: "(W)" },
    { name: "file-denied-wd-ad", of: "file", rights: "(WD,AD)" },
    { name: "file-denied-rd", of: "file", rights: "(RD)" },
  ] as const;
  for (const { name, of, rights } of denied) {
    const at = made(root, name);
    icacls(at[of], "/deny", `*S-1-1-0:${rights}`);
    measure(name, at[of]);
    if (of === "folder") measure(`${name}-file-inside`, at.file);
    icacls(at[of], "/remove:d", "*S-1-1-0");
  }

  for (const of of ["folder", "file"] as const) {
    const at = made(root, `read-only-attribute-${of}`);
    Bun.spawnSync(["attrib", "+R", at[of]]);
    measure(`read-only-attribute-${of}`, at[of]);
    Bun.spawnSync(["attrib", "-R", at[of]]);
  }
}

function longPaths(root: string) {
  const folder = join(root, LONG_SEGMENT, LONG_SEGMENT, LONG_SEGMENT);
  say("long-mkdir", {
    length: folder.length,
    made: attempt(() => mkdirSync(folder, { recursive: true })),
  });
  measure("long-folder", folder);
  const queue = join(folder, "queue.db");
  say("long-queue", { opened: stored(queue) });
  measure("long-file", queue);
}

const ATTEMPT = { wait: 2000, acquire: (begin: () => void) => begin() };

/** What the two stores say of a queue or of an index at this path. */
function stored(path: string) {
  return {
    queue: attempt(() => {
      const store = new QueueStore(path, new Connections());
      try {
        store.writeAct(ATTEMPT, () => store.savePass("measured", 1));
      } finally {
        store.close();
      }
    }),
    index: attempt(() => {
      const index = new UsageStore(path, new Connections());
      try {
        index.act(ATTEMPT, () => index.saveNextRead(path, 1));
      } finally {
        index.close();
      }
    }),
  };
}

function ownSqlite(root: string) {
  const at = made(root, "own-sqlite");
  const db = new Database(at.file, { readwrite: true });
  db.run("create table if not exists held (x)");
  db.run("begin immediate");
  db.run("insert into held values (1)");
  measure("own-sqlite-folder", at.folder);
  measure("own-sqlite-file", at.file);
  db.run("rollback");
  db.close();
}

async function heldFile(root: string) {
  for (const of of ["queue", "index"]) {
    const at = made(root, `held-empty-${of}`);
    const source = `import { dlopen, FFIType, ptr } from "bun:ffi";
const { symbols: k } = dlopen("kernel32.dll", { CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64], returns: FFIType.u64 } });
const name = new Uint8Array(Buffer.from(${JSON.stringify(`${at.file}\0`)}, "utf16le"));
console.log("ready " + k.CreateFileW(ptr(name), ${GENERIC_READ}, ${SHARE_READ}, null, ${OPEN_EXISTING}, 0, 0n));
await Bun.sleep(${HOLD_MS});`;
    const holder = Bun.spawn([process.execPath, "-e", source], {
      stdout: "pipe",
      stderr: "inherit",
    });
    say(
      `held-empty-${of}-holder`,
      new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim(),
    );
    measure(`held-empty-${of}-file`, at.file);
    say(`held-empty-${of}-stored`, stored(at.file));
    holder.kill();
    await holder.exited;
  }
}

/** The test of the record's script had its child read a file denied to everyone: what each reader of one is told. */
function deniedToAChild(root: string) {
  const home = join(root, "home");
  const folder = join(home, ".menisk", WAIT_RECORD_FOLDER);
  mkdirSync(folder, { recursive: true });
  const closed = join(
    folder,
    fileOf({ act: "end", day: dayOf(Date.now()), budget: 60_000, served: {}, gaveUp: 0 }),
  );
  writeFileSync(closed, "not a line\n");
  icacls(closed, "/deny", "*S-1-1-0:(RD)");
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const read = `require("node:fs").readFileSync(${JSON.stringify(closed)}); console.log("read")`;
  const script = join(import.meta.dir, "..", "..", "scripts", "wait-record.ts");
  for (const [name, args] of Object.entries({ eval: ["-e", read], script: [script] })) {
    const run = Bun.spawnSync([process.execPath, "--no-env-file", ...args], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    say(`child-read-${name}`, {
      code: run.exitCode,
      out: run.stdout.toString().slice(0, 600),
      error: run.stderr.toString().slice(0, 600),
    });
  }
  const privileges = Bun.spawnSync(["C:\\Windows\\System32\\whoami.exe", "/priv"]);
  say("privileges", privileges.stdout.toString().match(/Se(Backup|Restore)Privilege.*/g));
  say(
    "child-read-maker",
    attempt(() => readFileSync(closed)),
  );
  icacls(closed, "/remove:d", "*S-1-1-0");
}

const [verb, target] = process.argv.slice(2);
if (verb === "observe" && target !== undefined) {
  console.log(JSON.stringify(observe(target)));
} else {
  const root = mkdtempSync(join(tmpdir(), "menisk-verdict-"));
  const privileges = Bun.spawnSync(["whoami", "/priv"]).stdout.toString();
  say(
    "privileges",
    privileges.split(/\r?\n/).filter((line) => /Backup|Restore/.test(line)),
  );
  refusals(root);
  ownSqlite(root);
  longPaths(root);
  deniedToAChild(root);
  await heldFile(root);
}
