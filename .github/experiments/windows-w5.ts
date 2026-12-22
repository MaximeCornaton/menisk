// Temporary: the measurements W5 of the design note asks for, through the real open of a queue and through
// NtOpenFile. Printed, never gated. Removed in the next commit.
import { dlopen, FFIType, ptr, read, toArrayBuffer } from "bun:ffi";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../src/adapters/database.ts";
import { QUEUE_SCHEMA, QueueStore } from "../../src/adapters/queue-store.ts";

const { i32, u32, u64, ptr: pointer } = FFIType;
const { symbols: k } = dlopen("kernel32.dll", {
  CloseHandle: { args: [u64], returns: i32 },
});
const { symbols: nt } = dlopen("ntdll.dll", {
  NtOpenFile: { args: [pointer, u32, pointer, pointer, u32, u32], returns: u32 },
  RtlDosPathNameToNtPathName_U_WithStatus: {
    args: [pointer, pointer, pointer, pointer],
    returns: u32,
  },
  RtlFreeUnicodeString: { args: [pointer], returns: FFIType.void },
});

const say = (label: string, value: unknown) => console.log(`EXP ${label} ${JSON.stringify(value)}`);
const hex = (n: number) => `0x${(n >>> 0).toString(16)}`;
const wide = (text: string) => new Uint8Array(Buffer.from(`${text}\0`, "utf16le"));
const failure = (error: unknown) =>
  error instanceof Error
    ? {
        class: error.constructor.name,
        message: error.message,
        code: "code" in error ? error.code : undefined,
      }
    : { thrown: String(error) };

const GENERIC_READ = 0x80000000;
const FILE_WRITE_DATA = 0x2;
const SHARE_READ = 0x1;
const SHARE_ALL = 0x7;
const OPEN_EXISTING = 3;
const FILE_DIRECTORY_FILE = 0x1;
const FILE_NON_DIRECTORY_FILE = 0x40;
const OBJ_CASE_INSENSITIVE = 0x40;
const OBJECT_ATTRIBUTES = 48;
const UNICODE_STRING = 16;

/** NtOpenFile on a path, as one ArrayBuffer holds OBJECT_ATTRIBUTES, UNICODE_STRING and the name, so that every inner pointer is into a live argument. */
function ntOpen(path: string, options: number) {
  const dos = wide(path);
  const converted = new Uint8Array(UNICODE_STRING);
  const made = nt.RtlDosPathNameToNtPathName_U_WithStatus(ptr(dos), ptr(converted), null, null);
  if (made !== 0) return { conversion: hex(made) };
  const view = new DataView(converted.buffer);
  const length = view.getUint16(0, true);
  const nameAt = Number(view.getBigUint64(8, true));
  const name = new Uint8Array(toArrayBuffer(nameAt, 0, length)).slice();
  nt.RtlFreeUnicodeString(ptr(converted));

  const call = new Uint8Array(OBJECT_ATTRIBUTES + UNICODE_STRING + name.length);
  const calling = new DataView(call.buffer);
  const base = Number(ptr(call));
  const stringAt = OBJECT_ATTRIBUTES;
  calling.setUint16(stringAt, name.length, true);
  calling.setUint16(stringAt + 2, name.length, true);
  calling.setBigUint64(stringAt + 8, BigInt(base + OBJECT_ATTRIBUTES + UNICODE_STRING), true);
  call.set(name, OBJECT_ATTRIBUTES + UNICODE_STRING);
  calling.setUint32(0, OBJECT_ATTRIBUTES, true);
  calling.setBigUint64(16, BigInt(base + stringAt), true);
  calling.setUint32(24, OBJ_CASE_INSENSITIVE, true);
  const handle = new BigUint64Array(1);
  const block = new Uint8Array(16);
  const status = nt.NtOpenFile(
    ptr(handle),
    FILE_WRITE_DATA,
    ptr(call),
    ptr(block),
    SHARE_ALL,
    options,
  );
  if (handle[0]) k.CloseHandle(handle[0]);
  return { status: hex(status), nt: new TextDecoder("utf-16le").decode(name) };
}
/** Keeps a read from being dropped by a tool that sees no use of it. */
void read;

try {
  const folder = mkdtempSync(join(tmpdir(), "menisk-w5-"));

  // The queue, made by the real store, then held by another process for reading only.
  const queue = join(folder, "queue.db");
  const maker = new QueueStore(queue);
  maker.upgrade();
  maker.close();
  const holder = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { dlopen, FFIType, ptr } from "bun:ffi";
const { symbols: k } = dlopen("kernel32.dll", { CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64], returns: FFIType.u64 } });
const name = new Uint8Array(Buffer.from(${JSON.stringify(`${queue}\0`)}, "utf16le"));
const handle = k.CreateFileW(ptr(name), ${GENERIC_READ}, ${SHARE_READ}, null, ${OPEN_EXISTING}, 0, 0n);
console.log("ready " + handle);
await Bun.sleep(120_000);`,
    ],
    { stdout: "pipe" },
  );
  say("w5-holder", {
    said: new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim(),
  });

  try {
    const db = openDatabase(queue, QUEUE_SCHEMA, { create: false });
    say("w5-writer-create-false-on-held-queue", { returned: db ? "a database" : "undefined" });
    db?.close();
  } catch (error) {
    say("w5-writer-create-false-on-held-queue", failure(error));
  }
  try {
    const store = new QueueStore(queue);
    store.upgrade();
    store.close();
    say("w5-store-create-true-on-held-queue", { opened: true });
  } catch (error) {
    say("w5-store-create-true-on-held-queue", failure(error));
  }

  // NtOpenFile through the conversion that CreateFileW itself uses.
  const file = join(folder, "plain.db");
  writeFileSync(file, "x");
  const denied = mkdtempSync(join(tmpdir(), "menisk-w5-denied-"));
  const icacls = Bun.spawnSync(["icacls", denied, "/deny", "*S-1-1-0:(WD,AD)"], { stdout: "pipe" });
  say("w5-icacls-folder", { exit: icacls.exitCode });
  const deniedFile = join(folder, "denied.db");
  writeFileSync(deniedFile, "x");
  const icaclsFile = Bun.spawnSync(["icacls", deniedFile, "/deny", "*S-1-1-0:(W)"], {
    stdout: "pipe",
  });
  say("w5-icacls-file", { exit: icaclsFile.exitCode });
  say("w5-nt-writable-folder", ntOpen(folder, FILE_DIRECTORY_FILE));
  say("w5-nt-writable-file", ntOpen(file, FILE_NON_DIRECTORY_FILE));
  say("w5-nt-missing-folder", ntOpen(join(folder, "missing"), FILE_DIRECTORY_FILE));
  say("w5-nt-folder-no-directory-option", ntOpen(folder, 0));
  say("w5-nt-file-with-directory-option", ntOpen(file, FILE_DIRECTORY_FILE));
  say("w5-nt-held-file", ntOpen(queue, FILE_NON_DIRECTORY_FILE));
  say("w5-nt-denied-folder", ntOpen(denied, FILE_DIRECTORY_FILE));
  say("w5-nt-denied-file", ntOpen(deniedFile, FILE_NON_DIRECTORY_FILE));
  holder.kill();

  // A queue at a path beyond 260 characters, under a writable folder.
  let long = folder;
  while (long.length < 300) long = join(long, "a-folder-with-a-long-name");
  try {
    mkdirSync(long, { recursive: true });
    const path = join(long, "queue.db");
    say("w5-long-path-length", { length: path.length });
    const store = new QueueStore(path);
    store.upgrade();
    store.close();
    say("w5-long-path-store-create-true", { opened: true });
  } catch (error) {
    say("w5-long-path-store-create-true", failure(error));
  }
} catch (error) {
  say("w5-failed", failure(error));
}
