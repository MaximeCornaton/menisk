import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";
import {
  PERFORMANCE,
  type ProcessRecord,
  parentIfOlder,
  processesOf,
  RELATION_PROCESSOR_CORE,
  STATUS_INFO_LENGTH_MISMATCH,
  statusOf,
} from "./parse.ts";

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
/** 1 MiB holds a few thousand processes: one call is usual. */
const FIRST_SNAPSHOT = 1024 * 1024;
const SNAPSHOT_MARGIN = 64 * 1024;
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
function readSnapshot(): Map<number, ProcessRecord> {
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
    size = (needed[0] ?? size) + SNAPSHOT_MARGIN;
  }
  throw new NoAnswer("Windows does not list the processes");
}

let snapshotOfThisTurn: Map<number, ProcessRecord> | undefined;

/**
 * Every process that lives, read once for the whole synchronous turn: a pid, its parent, its start and its
 * memory are all asked of the same instant, and the next turn reads again.
 */
function snapshot(): Map<number, ProcessRecord> {
  if (snapshotOfThisTurn === undefined) {
    snapshotOfThisTurn = readSnapshot();
    queueMicrotask(() => {
      snapshotOfThisTurn = undefined;
    });
  }
  return snapshotOfThisTurn;
}

export const allPids = (): number[] => [...snapshot().keys()];

/** The start of a process as FILETIME, undefined for one that has ended. */
export const creationTimeOf = (pid: number): bigint | undefined => snapshot().get(pid)?.born;

/** Undefined for a process that has ended; 0 when the parent it names cannot be vouched for. */
export function parentOf(pid: number): number | undefined {
  const record = snapshot().get(pid);
  if (record === undefined) return undefined;
  return parentIfOlder(record.parent, snapshot().get(record.parent)?.born, record.born);
}

/** Bytes of private memory committed (the commit charge); 0 for a process that has ended, which needs nothing. */
export const privateBytesOf = (pid: number): number => snapshot().get(pid)?.privateBytes ?? 0;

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
