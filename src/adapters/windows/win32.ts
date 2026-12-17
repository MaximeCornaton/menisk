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
} from "./parse.ts";

const { i32, u32, u64, ptr } = FFIType;
// A HANDLE is not an address: u64, never ptr (Bun's FFI documentation).
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  K32EnumProcesses: { args: [ptr, u32, ptr], returns: i32 },
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  CloseHandle: { args: [u64], returns: i32 },
  WaitForSingleObject: { args: [u64, u32], returns: u32 },
  GetProcessTimes: { args: [u64, ptr, ptr, ptr, ptr], returns: i32 },
  QueryFullProcessImageNameW: { args: [u64, u32, ptr, ptr], returns: i32 },
  K32GetProcessMemoryInfo: { args: [u64, ptr, u32], returns: i32 },
  K32GetPerformanceInfo: { args: [ptr, u32], returns: i32 },
  GetLogicalProcessorInformationEx: { args: [u32, ptr, ptr], returns: i32 },
  GetCurrentProcess: { args: [], returns: u64 },
  GetPriorityClass: { args: [u64], returns: u32 },
  SetPriorityClass: { args: [u64, u32], returns: i32 },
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

/** Runs `use` on a process that lives and that this user may query; undefined for any other. */
function withLive<T>(pid: number, use: (handle: bigint) => T): T | undefined {
  if (pid <= 0) return undefined;
  const handle = BigInt(
    kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, 0, pid),
  );
  if (handle === 0n) return undefined;
  try {
    return hasEnded(kernel32.WaitForSingleObject(handle, 0)) ? undefined : use(handle);
  } finally {
    kernel32.CloseHandle(handle);
  }
}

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

/** Creation time as FILETIME, undefined for a process that has ended or is not ours to open. */
export function creationTimeOf(pid: number): bigint | undefined {
  return withLive(pid, (handle) => {
    const [creation, exit, kernel, user] = [8, 8, 8, 8].map((size) => new Uint8Array(size)) as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ];
    return kernel32.GetProcessTimes(handle, creation, exit, kernel, user) === 0
      ? undefined
      : creationOf(creation);
  });
}

/** Undefined for a process that has ended; 0 when the parent it names cannot be vouched for. */
export function parentOf(pid: number): number | undefined {
  const born = creationTimeOf(pid);
  if (born === undefined) return undefined;
  const information = new Uint8Array(BASIC_INFORMATION.size);
  const read = withLive(pid, (handle) =>
    ntdll.NtQueryInformationProcess(
      handle,
      PROCESS_BASIC_INFORMATION_CLASS,
      information,
      information.length,
      null,
    ),
  );
  if (read === undefined || read < 0) return undefined;
  const parent = parentFrom(information);
  return parentIfOlder(parent, creationTimeOf(parent), born);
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

/** Bytes of private memory committed; 0 for a process that has ended, which needs nothing. */
export function privateBytesOf(pid: number): number {
  return (
    withLive(pid, (handle) => {
      const counters = new Uint8Array(MEMORY_COUNTERS.size);
      new DataView(counters.buffer).setUint32(0, counters.length, true);
      return kernel32.K32GetProcessMemoryInfo(handle, counters, counters.length) === 0
        ? 0
        : privateBytes(counters);
    }) ?? 0
  );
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

export const currentProcess = () => BigInt(kernel32.GetCurrentProcess());
export const priorityClassOf = (handle: bigint) => kernel32.GetPriorityClass(handle);
export const setPriorityClass = (handle: bigint, priority: number) =>
  kernel32.SetPriorityClass(handle, priority) !== 0;
