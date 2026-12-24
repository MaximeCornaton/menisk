import { ptr as addressOf, dlopen, FFIType } from "bun:ffi";
import { LITTLE_ENDIAN } from "../byte-order.ts";
import { NoAnswer } from "../no-answer.ts";
import type { ProcessHandles } from "./end.ts";
import { SnapshotReader } from "./look.ts";
import { PERFORMANCE, RELATION_PROCESSOR_CORE, STATUS_SUCCESS, startText } from "./parse.ts";

/**
 * The FFI facade of Windows: the only module that calls kernel32 and ntdll. It owns the `SnapshotReader`
 * (`snapshots`) and the `ProcessHandles` (`handles`) that the Windows adapter is built from.
 */
const { i32, u32, u64, ptr } = FFIType;
// A HANDLE is not an address: u64, never ptr (Bun's FFI documentation).
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  CloseHandle: { args: [u64], returns: i32 },
  QueryFullProcessImageNameW: { args: [u64, u32, ptr, ptr], returns: i32 },
  K32GetPerformanceInfo: { args: [ptr, u32], returns: i32 },
  GetLogicalProcessorInformationEx: { args: [u32, ptr, ptr], returns: i32 },
  GetProcessTimes: { args: [u64, ptr, ptr, ptr, ptr], returns: i32 },
  TerminateProcess: { args: [u64, u32], returns: i32 },
});
// Undocumented for the future (Microsoft says it may be altered): see docs/architecture.md.
const { symbols: ntdll } = dlopen("ntdll.dll", {
  NtQuerySystemInformation: { args: [i32, ptr, u32, ptr], returns: i32 },
  RtlDosPathNameToNtPathName_U_WithStatus: { args: [ptr, ptr, ptr, ptr], returns: u32 },
  RtlFreeUnicodeString: { args: [ptr], returns: FFIType.void },
  NtOpenFile: { args: [ptr, u32, ptr, ptr, u32, u32], returns: u32 },
});

const PROCESS_TERMINATE = 0x0001;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
/** What a handle to read a process needs, and what one to end it needs besides. */
const TO_READ = PROCESS_QUERY_LIMITED_INFORMATION;
const TO_END = PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION;
/**
 * The exit code of a process that `TerminateProcess` ends: the one the runtime's own `kill` leaves (what
 * `GetExitCodeProcess` tells, whatever the runtime then says of its signal), so a command ended here and one
 * ended by its parent end alike.
 */
export const TERMINATED_EXIT_CODE = 1;
const SYSTEM_PROCESS_INFORMATION = 5;
const LONGEST_PATH = 4096;
/** Writing data in a file; in a folder the same bit makes a file in it. */
const FILE_WRITE_DATA = 0x2;
/** Read, write and delete: the open asked is refused by no other holder that lets these be shared. */
const SHARE_ALL = 0x7;
const OBJ_CASE_INSENSITIVE = 0x40;
/** The structures of an open by `NtOpenFile` (ntdef.h, 64-bit), in one buffer: where each one starts, and their fields. */
const OPENING = { attributes: 0, name: 48, outcome: 64, handle: 80, size: 88 };
const ATTRIBUTES = { length: 0, objectName: 16, flags: 24, size: 48 };

/** A FILETIME: 100 ns ticks since 1601, in 8 bytes. */
const filetime = () => new BigUint64Array(1);

/** A handle of the process with this access, undefined when it has ended or is not ours to open. */
function openHandle(pid: number, access: number): bigint | undefined {
  if (pid <= 0) return undefined;
  const handle = BigInt(kernel32.OpenProcess(access, 0, pid));
  return handle === 0n ? undefined : handle;
}

const closeHandle = (handle: bigint): void => void kernel32.CloseHandle(handle);

/** Runs `use` with a handle of the process that may be read, and closes it. Undefined when it has ended or is not ours to open. */
function withHandle<T>(pid: number, use: (handle: bigint) => T): T | undefined {
  const handle = openHandle(pid, TO_READ);
  if (handle === undefined) return undefined;
  try {
    return use(handle);
  } finally {
    closeHandle(handle);
  }
}

/** When the process of this handle started, as `GetProcessTimes` says it, written as a look writes it. */
function createdAt(handle: bigint): string | undefined {
  const created = filetime();
  // The times of the end, of the kernel and of the user are asked and not wanted: the call fills all four.
  const told = kernel32.GetProcessTimes(handle, created, filetime(), filetime(), filetime());
  return told === 0 ? undefined : startText(created[0] ?? 0n);
}

/** What `windowsEnd` asks of Windows. */
export const handles: ProcessHandles = {
  open: (pid) => openHandle(pid, TO_END),
  createdAt,
  // A process that has ended meanwhile is not an error: there is nothing left to end.
  terminate: (handle) => void kernel32.TerminateProcess(handle, TERMINATED_EXIT_CODE),
  close: closeHandle,
};

/** The file of its program, empty when Windows does not tell or the process is not ours to open. */
export function pathOf(pid: number): string {
  return (
    withHandle(pid, (handle) => {
      const path = new Uint16Array(LONGEST_PATH);
      const length = new Uint32Array([path.length]);
      if (kernel32.QueryFullProcessImageNameW(handle, 0, path, length) === 0) return "";
      return new TextDecoder("utf-16le").decode(path.subarray(0, length[0]));
    }) ?? ""
  );
}

/** The processes of Windows, read as the system call gives them. */
export const snapshots = new SnapshotReader((bytes, needed) =>
  ntdll.NtQuerySystemInformation(SYSTEM_PROCESS_INFORMATION, bytes, bytes.length, needed),
);

/** `PERFORMANCE_INFORMATION`, as written. */
export function performance(): Uint8Array {
  const information = new Uint8Array(PERFORMANCE.size);
  new DataView(information.buffer).setUint32(PERFORMANCE.cb, information.length, LITTLE_ENDIAN);
  if (kernel32.K32GetPerformanceInfo(information, information.length) === 0)
    throw new NoAnswer("Windows does not tell its memory");
  return information;
}

/** The records of `RelationProcessorCore` and how many bytes of them are written. */
export function coreRecords(): { records: Uint8Array; used: number } {
  const needed = new Uint32Array(1);
  // Too small on purpose: the call fails and says how much it needs.
  kernel32.GetLogicalProcessorInformationEx(RELATION_PROCESSOR_CORE, null, needed);
  const records = new Uint8Array(needed[0] ?? 0);
  if (
    records.length === 0 ||
    kernel32.GetLogicalProcessorInformationEx(RELATION_PROCESSOR_CORE, records, needed) === 0
  )
    throw new NoAnswer("Windows does not tell its cores");
  return { records, used: needed[0] ?? 0 };
}

/**
 * The NTSTATUS of an open of this file or folder for writing, which writes nothing and is closed at once. The path is
 * the one `CreateFileW` would open. A path that cannot be made into one of the system gives the status of that.
 */
export function openStatus(path: string): number {
  const dos = Buffer.from(`${path}\0`, "utf16le");
  const bytes = new Uint8Array(OPENING.size);
  const view = new DataView(bytes.buffer);
  const name = bytes.subarray(OPENING.name, OPENING.outcome);
  const named = ntdll.RtlDosPathNameToNtPathName_U_WithStatus(dos, name, null, null);
  if (named !== STATUS_SUCCESS) return named;
  try {
    const attributes = OPENING.attributes;
    view.setUint32(attributes + ATTRIBUTES.length, ATTRIBUTES.size, LITTLE_ENDIAN);
    const nameAt = BigInt(addressOf(bytes)) + BigInt(OPENING.name);
    view.setBigUint64(attributes + ATTRIBUTES.objectName, nameAt, LITTLE_ENDIAN);
    view.setUint32(attributes + ATTRIBUTES.flags, OBJ_CASE_INSENSITIVE, LITTLE_ENDIAN);
    const status = ntdll.NtOpenFile(
      bytes.subarray(OPENING.handle),
      FILE_WRITE_DATA,
      bytes.subarray(attributes),
      bytes.subarray(OPENING.outcome),
      SHARE_ALL,
      0,
    );
    const handle = view.getBigUint64(OPENING.handle, LITTLE_ENDIAN);
    if (handle !== 0n) closeHandle(handle);
    return status;
  } finally {
    ntdll.RtlFreeUnicodeString(name);
  }
}
