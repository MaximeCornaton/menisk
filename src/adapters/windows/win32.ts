import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";
import {
  BASIC_INFORMATION,
  creationOf,
  hasEnded,
  MEMORY_COUNTERS,
  mayBeCut,
  PERFORMANCE,
  parentFrom,
  parentIfOlder,
  pidsOf,
  privateBytes,
  RELATION_PROCESSOR_CORE,
  whyNoHandle,
} from "./parse.ts";

const { i32, u32, u64, ptr } = FFIType;
// A HANDLE is not an address: u64, never ptr (Bun's FFI documentation).
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  K32EnumProcesses: { args: [ptr, u32, ptr], returns: i32 },
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  CloseHandle: { args: [u64], returns: i32 },
  TerminateProcess: { args: [u64, u32], returns: i32 },
  WaitForSingleObject: { args: [u64, u32], returns: u32 },
  GetProcessTimes: { args: [u64, ptr, ptr, ptr, ptr], returns: i32 },
  QueryFullProcessImageNameW: { args: [u64, u32, ptr, ptr], returns: i32 },
  K32GetProcessMemoryInfo: { args: [u64, ptr, u32], returns: i32 },
  K32GetPerformanceInfo: { args: [ptr, u32], returns: i32 },
  GetLogicalProcessorInformationEx: { args: [u32, ptr, ptr], returns: i32 },
  GetCurrentProcess: { args: [], returns: u64 },
  GetLastError: { args: [], returns: u32 },
});
// Undocumented for the future (Microsoft says it may be altered): see docs/architecture.md.
const { symbols: ntdll } = dlopen("ntdll.dll", {
  NtQueryInformationProcess: { args: [u64, i32, ptr, u32, ptr], returns: i32 },
});

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
/** WaitForSingleObject needs it on the handle. */
const SYNCHRONIZE = 0x100000;
const PROCESS_BASIC_INFORMATION_CLASS = 0;
const LONGEST_PATH = 4096;
const FIRST_LIST = 1024;

/** What `OpenProcess` made of a pid: a handle, a process that is not ours to open, or no process. */
type Opened = { handle: bigint } | "denied" | "gone";

function open(pid: number): Opened {
  if (pid <= 0) return "gone";
  const handle = BigInt(
    kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, 0, pid),
  );
  if (handle !== 0n) return { handle };
  // A process we may not open (elevated, another session) lives: only "no such process" means gone.
  return whyNoHandle(kernel32.GetLastError());
}

/** Runs `use` on a process that lives and that this user may query; undefined for any other. */
function withLive<T>(pid: number, use: (handle: bigint) => T): T | undefined {
  const opened = open(pid);
  if (opened === "denied" || opened === "gone") return undefined;
  try {
    return hasEnded(kernel32.WaitForSingleObject(opened.handle, 0))
      ? undefined
      : use(opened.handle);
  } finally {
    kernel32.CloseHandle(opened.handle);
  }
}

/** True for a process that exists and cannot be opened: it lives, and nothing more of it can be read. */
export const isDenied = (pid: number): boolean => open(pid) === "denied";

/** The pid of every process, those that ended and still have a handle open included. */
export function allPids(): number[] {
  for (let size = FIRST_LIST; ; size *= 2) {
    const pids = new Uint32Array(size);
    const used = new Uint32Array(1);
    if (kernel32.K32EnumProcesses(pids, pids.byteLength, used) === 0)
      throw new NoAnswer("Windows does not list the processes");
    // Twice what there is now would not fit: ask again with more room.
    if (!mayBeCut(used[0] ?? 0, pids.byteLength))
      return pidsOf(new Uint8Array(pids.buffer), used[0] ?? 0);
  }
}

/** Creation time of an open process as FILETIME, undefined when Windows does not tell. */
function creationOfHandle(handle: bigint): bigint | undefined {
  const [creation, exit, kernel, user] = [8, 8, 8, 8].map((size) => new Uint8Array(size)) as [
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
  ];
  return kernel32.GetProcessTimes(handle, creation, exit, kernel, user) === 0
    ? undefined
    : creationOf(creation);
}

/** Creation time as FILETIME, undefined for a process that has ended or is not ours to open. */
export function creationTimeOf(pid: number): bigint | undefined {
  return withLive(pid, creationOfHandle);
}

/** The parent a process names, whether it lives or not, with the time the process was created. One handle serves both. */
function namedParentOf(pid: number): { parent: number; born: bigint } | undefined {
  return withLive(pid, (handle) => {
    const born = creationOfHandle(handle);
    const information = new Uint8Array(BASIC_INFORMATION.size);
    const read = ntdll.NtQueryInformationProcess(
      handle,
      PROCESS_BASIC_INFORMATION_CLASS,
      information,
      information.length,
      null,
    );
    return born === undefined || read < 0 ? undefined : { parent: parentFrom(information), born };
  });
}

/** Undefined for a process that has ended; 0 when the parent it names cannot be vouched for. */
export function parentOf(pid: number): number | undefined {
  const named = namedParentOf(pid);
  if (named === undefined) return undefined;
  return parentIfOlder(named.parent, creationTimeOf(named.parent), named.born);
}

/** The file of its program, empty when Windows does not tell. */
export function pathOf(pid: number): string {
  return (
    withLive(pid, (handle) => {
      const path = new Uint16Array(LONGEST_PATH);
      const length = new Uint32Array([path.length]);
      if (kernel32.QueryFullProcessImageNameW(handle, 0, path, length) === 0) return "";
      return new TextDecoder("utf-16le").decode(path.subarray(0, length[0]));
    }) ?? ""
  );
}

/** Bytes of private memory committed by the process of this handle; 0 when Windows does not tell. */
export function privateBytesOfHandle(handle: bigint): number {
  const counters = new Uint8Array(MEMORY_COUNTERS.size);
  new DataView(counters.buffer).setUint32(0, counters.length, true);
  return kernel32.K32GetProcessMemoryInfo(handle, counters, counters.length) === 0
    ? 0
    : privateBytes(counters);
}

/** Bytes of private memory committed; 0 for a process that has ended, which needs nothing. */
export function privateBytesOf(pid: number): number {
  return withLive(pid, privateBytesOfHandle) ?? 0;
}

const PROCESS_TERMINATE = 0x1;

/**
 * Ends the process that has this start, by the handle it was checked on: the creation time is read on the very
 * handle that is then terminated, so a pid that is another process by now is never reached. Nothing for a
 * process that ended, is not ours to open, or started at another time.
 */
export function terminateIdentity(pid: number, born: string): void {
  const handle = BigInt(
    kernel32.OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid),
  );
  if (handle === 0n) return;
  try {
    if (creationOfHandle(handle)?.toString() === born) kernel32.TerminateProcess(handle, 1);
  } finally {
    kernel32.CloseHandle(handle);
  }
}

/** `PERFORMANCE_INFORMATION`, as written. */
export function performance(): Uint8Array {
  const information = new Uint8Array(PERFORMANCE.size);
  new DataView(information.buffer).setUint32(0, information.length, true);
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
