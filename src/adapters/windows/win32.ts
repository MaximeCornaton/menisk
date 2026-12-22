import { dlopen, FFIType } from "bun:ffi";
import { mayBeChildOf } from "../../domain/processes.ts";
import { LITTLE_ENDIAN } from "../byte-order.ts";
import { NoAnswer } from "../no-answer.ts";
import {
  FIRST_SNAPSHOT,
  grownSnapshot,
  PERFORMANCE,
  processesOf,
  RELATION_PROCESSOR_CORE,
  STATUS_INFO_LENGTH_MISMATCH,
  startText,
  statusOf,
} from "./parse.ts";
import { type Processes, Snapshots } from "./snapshot.ts";

const { i32, u32, u64, ptr } = FFIType;
// A HANDLE is not an address: u64, never ptr (Bun's FFI documentation).
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  CloseHandle: { args: [u64], returns: i32 },
  QueryFullProcessImageNameW: { args: [u64, u32, ptr, ptr], returns: i32 },
  K32GetPerformanceInfo: { args: [ptr, u32], returns: i32 },
  GetLogicalProcessorInformationEx: { args: [u32, ptr, ptr], returns: i32 },
});
// Undocumented for the future (Microsoft says it may be altered): see docs/architecture.md.
const { symbols: ntdll } = dlopen("ntdll.dll", {
  NtQuerySystemInformation: { args: [i32, ptr, u32, ptr], returns: i32 },
});

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const SYSTEM_PROCESS_INFORMATION = 5;
const LONGEST_PATH = 4096;
/** The list can grow between two reads, so a read is tried again, but not for ever. */
const MAX_SNAPSHOT_TRIES = 5;

/** The file of its program, empty when Windows does not tell or the process is not ours to open. */
export function pathOf(pid: number): string {
  if (pid <= 0) return "";
  const handle = BigInt(kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid));
  if (handle === 0n) return "";
  try {
    const path = new Uint16Array(LONGEST_PATH);
    const length = new Uint32Array([path.length]);
    if (kernel32.QueryFullProcessImageNameW(handle, 0, path, length) === 0) return "";
    return new TextDecoder("utf-16le").decode(path.subarray(0, length[0]));
  } finally {
    kernel32.CloseHandle(handle);
  }
}

/** Reads every process at once, with the buffer that fits it. */
function readSnapshot(): Processes {
  let size = FIRST_SNAPSHOT;
  for (let tries = 0; tries < MAX_SNAPSHOT_TRIES; tries++) {
    const bytes = new Uint8Array(size);
    const needed = new Uint32Array(1);
    const status = statusOf(
      ntdll.NtQuerySystemInformation(SYSTEM_PROCESS_INFORMATION, bytes, bytes.length, needed),
    );
    if (status === 0) return new Map(processesOf(bytes).map((record) => [record.pid, record]));
    if (status !== STATUS_INFO_LENGTH_MISMATCH) break;
    // The list grew while it was read: ask again with room for what Windows now says, and a margin.
    size = grownSnapshot(size, needed[0] ?? 0);
  }
  throw new NoAnswer("Windows does not list the processes");
}

const snapshots = new Snapshots(readSnapshot, queueMicrotask);

export const allPids = (): number[] => [...snapshots.all().keys()];

/** The start of a process, undefined for one that has ended. */
export const startOf = (pid: number): string | undefined => {
  const record = snapshots.record(pid);
  return record && startText(record.born);
};

/**
 * Undefined for a process that has ended; 0 when the parent it names is no parent: one that has ended, or is not
 * ours to open, cannot be vouched for, and one that started after the child is a pid given again.
 */
export function parentOf(pid: number): number | undefined {
  const record = snapshots.record(pid);
  if (record === undefined) return undefined;
  const parent = snapshots.all().get(record.parent);
  const vouched =
    parent !== undefined && mayBeChildOf(startText(record.born), startText(parent.born));
  return vouched ? record.parent : 0;
}

/** Bytes of private memory committed (the commit charge); 0 for a process that has ended, which needs nothing. */
export const privateBytesOf = (pid: number): number => snapshots.record(pid)?.privateBytes ?? 0;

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
