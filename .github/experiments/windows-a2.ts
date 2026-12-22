// Temporary: the measurements A2 of the design note asks for. Printed, never gated. Removed in the next commit.
import { dlopen, FFIType, ptr } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { i32, u32, u64 } = FFIType;
const { symbols: k } = dlopen("kernel32.dll", {
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  CloseHandle: { args: [u64], returns: i32 },
  TerminateProcess: { args: [u64, u32], returns: i32 },
  GetExitCodeProcess: { args: [u64, FFIType.ptr], returns: i32 },
  CreateFileW: {
    args: [FFIType.ptr, u32, u32, FFIType.ptr, u32, u32, u64],
    returns: u64,
  },
  GetLastError: { args: [], returns: u32 },
});
const { symbols: nt } = dlopen("ntdll.dll", {
  NtOpenFile: { args: [FFIType.ptr, u32, FFIType.ptr, FFIType.ptr, u32, u32], returns: i32 },
});

const say = (label: string, value: unknown) =>
  console.log(
    `EXP ${label} ${JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`,
  );
const wide = (text: string) => new Uint16Array([...text, "\0"].map((c) => c.charCodeAt(0)));
const hex = (n: number) => `0x${(n >>> 0).toString(16)}`;

const PROCESS_TERMINATE = 0x1;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const WAIT = ["-e", "await Bun.sleep(60_000)"];

// (a) how a child ends, by the runtime's kill and by TerminateProcess, and what Windows itself keeps of it.
async function ended(
  way: "kill()" | 'kill("SIGKILL")' | 'kill("SIGTERM")' | "TerminateProcess(h, 1)",
) {
  const child = Bun.spawn([process.execPath, ...WAIT], { stdout: "ignore" });
  await Bun.sleep(500);
  const handle = BigInt(
    k.OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, 0, child.pid),
  );
  if (way === "kill()") child.kill();
  else if (way === 'kill("SIGKILL")') child.kill("SIGKILL");
  else if (way === 'kill("SIGTERM")') child.kill("SIGTERM");
  else k.TerminateProcess(handle, 1);
  const exited = await child.exited;
  const code = new Uint32Array(1);
  const told = k.GetExitCodeProcess(handle, code);
  k.CloseHandle(handle);
  say("a", {
    way,
    exitCode: child.exitCode,
    signalCode: child.signalCode,
    exited,
    getExitCodeProcess: told,
    raw: code[0],
  });
}
for (const way of [
  "kill()",
  'kill("SIGKILL")',
  'kill("SIGTERM")',
  "TerminateProcess(h, 1)",
] as const)
  await ended(way);

// (b) what an open for writing says of a file another process holds for reading only, and of a denied folder.
const GENERIC_READ = 0x80000000;
const FILE_WRITE_DATA = 0x2;
const SYNCHRONIZE = 0x100000;
const SHARE_READ = 0x1;
const SHARE_ALL = 0x7;
const OPEN_EXISTING = 3;
const BACKUP_SEMANTICS = 0x02000000;
const INVALID = 0xffffffffffffffffn;

function createFile(path: string, access: number, share: number, flags: number) {
  const name = wide(path);
  const handle = BigInt(k.CreateFileW(ptr(name), access, share, null, OPEN_EXISTING, flags, 0n));
  const error = k.GetLastError();
  if (handle !== INVALID) k.CloseHandle(handle);
  return { opened: handle !== INVALID, lastError: error };
}

function ntOpen(path: string, access: number, flags: number) {
  const name = wide(`\\??\\${path}`);
  const unicode = new DataView(new ArrayBuffer(16));
  unicode.setUint16(0, (name.length - 1) * 2, true);
  unicode.setUint16(2, name.length * 2, true);
  unicode.setBigUint64(8, BigInt(ptr(name)), true);
  const attributes = new DataView(new ArrayBuffer(48));
  attributes.setUint32(0, 48, true);
  attributes.setBigUint64(16, BigInt(ptr(new Uint8Array(unicode.buffer))), true);
  attributes.setUint32(24, 0x40, true);
  const handle = new BigUint64Array(1);
  const block = new Uint8Array(16);
  const status = nt.NtOpenFile(
    ptr(handle),
    access,
    ptr(new Uint8Array(attributes.buffer)),
    ptr(block),
    SHARE_ALL,
    flags,
  );
  if (handle[0]) k.CloseHandle(handle[0]);
  return { status: hex(status) };
}

try {
  const folder = mkdtempSync(join(tmpdir(), "menisk-a2-"));
  const held = join(folder, "held.db");
  writeFileSync(held, "x");
  const holder = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { dlopen, FFIType, ptr } from "bun:ffi";
const { symbols: k } = dlopen("kernel32.dll", { CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64], returns: FFIType.u64 } });
const name = new Uint16Array([...${JSON.stringify(held)}, "\\0"].map((c) => c.charCodeAt(0)));
const handle = k.CreateFileW(ptr(name), ${GENERIC_READ}, ${SHARE_READ}, null, ${OPEN_EXISTING}, 0, 0n);
console.log("ready " + handle);
await Bun.sleep(60_000);`,
    ],
    { stdout: "pipe" },
  );
  const first = new TextDecoder().decode((await holder.stdout.getReader().read()).value);
  say("b-holder", { said: first.trim() });
  say("b-createfile-write-on-held-file", createFile(held, FILE_WRITE_DATA, SHARE_ALL, 0));
  say("b-ntopenfile-write-on-held-file", ntOpen(held, FILE_WRITE_DATA | SYNCHRONIZE, 0x20));
  holder.kill();

  const denied = mkdtempSync(join(tmpdir(), "menisk-a2-denied-"));
  const icacls = Bun.spawnSync(["icacls", denied, "/deny", "*S-1-1-0:(WD,AD)"], { stdout: "pipe" });
  say("b-icacls", { exit: icacls.exitCode });
  say(
    "b-createfile-write-on-denied-folder-plain",
    createFile(denied, FILE_WRITE_DATA, SHARE_ALL, 0),
  );
  say(
    "b-createfile-write-on-denied-folder-backup",
    createFile(denied, FILE_WRITE_DATA, SHARE_ALL, BACKUP_SEMANTICS),
  );
  say("b-ntopenfile-write-on-denied-folder", ntOpen(denied, FILE_WRITE_DATA | SYNCHRONIZE, 0x21));
  const file = join(folder, "denied.db");
  writeFileSync(file, "x");
  Bun.spawnSync(["icacls", file, "/deny", "*S-1-1-0:(W)"], { stdout: "ignore" });
  say("b-createfile-write-on-denied-file", createFile(file, FILE_WRITE_DATA, SHARE_ALL, 0));
  say("b-ntopenfile-write-on-denied-file", ntOpen(file, FILE_WRITE_DATA | SYNCHRONIZE, 0x20));
} catch (error) {
  say("b-failed", { error: String(error) });
}
