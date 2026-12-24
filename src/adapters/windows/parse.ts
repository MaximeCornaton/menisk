import type { Room } from "../../domain/room.ts";
import type { WriteVerdict } from "../../domain/write-verdict.ts";
import { LITTLE_ENDIAN } from "../byte-order.ts";

/** What the Win32 calls write, read as the 64-bit layouts Microsoft Learn documents. Pure: tested on recorded bytes. */
const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** `SYSTEM_PROCESS_INFORMATION` (winternl.h, 64-bit): where each field of one process starts. */
export const PROCESS_RECORD = {
  next: 0,
  threads: 4,
  created: 32,
  pid: 80,
  parent: 88,
  privateBytes: 200,
  /** The record ends here: a shorter one is not a process. */
  size: 208,
};
/** The start of a process as the system text that names it: the FILETIME, which no other process ever has. */
export const startText = (filetime: bigint): string => filetime.toString();

/** What the snapshot says of one process. */
export type ProcessRecord = {
  pid: number;
  parent: number;
  born: bigint;
  privateBytes: number;
  threads: number;
};

/** `PERFORMANCE_INFORMATION` (psapi.h). The counts are in pages. */
export const PERFORMANCE = {
  /** `cb`: the size of the structure, which the caller writes before the call. */
  cb: 0,
  size: 104,
  commitTotal: 8,
  commitLimit: 16,
  physicalTotal: 32,
  physicalAvailable: 40,
  pageSize: 80,
};
/** `LOGICAL_PROCESSOR_RELATIONSHIP` and the head of `SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX`. */
export const RELATION_PROCESSOR_CORE = 0;
const RECORD_HEAD = { relationship: 0, size: 4, length: 8 };

const LOW_32_BITS = 0xffffffffn;

/** 1 MiB holds a few thousand processes: one call is usual. */
export const FIRST_SNAPSHOT = 1024 * 1024;
const SNAPSHOT_MARGIN = 64 * 1024;

/**
 * The size of the buffer to try again with, when the list grew while it was read: what Windows now says it needs,
 * and a margin for what is made since. A buffer never shrinks: a needed size of 0 (Windows said nothing) keeps it.
 */
export const grownSnapshot = (size: number, needed: number): number =>
  Math.max(size, needed) + SNAPSHOT_MARGIN;

/** `STATUS_SUCCESS`: the call of the system did what it was asked. */
export const STATUS_SUCCESS = 0;
/** `STATUS_INFO_LENGTH_MISMATCH`: the buffer was too small for the snapshot. */
export const STATUS_INFO_LENGTH_MISMATCH = 0xc0000004;
/** An NTSTATUS comes back as a signed 32-bit number: its unsigned form is the one Microsoft writes. */
export const statusOf = (returned: number): number => returned >>> 0;

/**
 * The records of a `SystemProcessInformation` snapshot, chained by `NextEntryOffset` (0 on the last).
 * A process that has ended and is still held by a handle stays in the list with no thread: it is not one.
 */
export function processesOf(bytes: Uint8Array): ProcessRecord[] {
  const view = viewOf(bytes);
  const records: ProcessRecord[] = [];
  for (let at = 0; at + PROCESS_RECORD.size <= bytes.length; ) {
    const threads = view.getUint32(at + PROCESS_RECORD.threads, LITTLE_ENDIAN);
    const field = (offset: number) => view.getBigUint64(at + offset, LITTLE_ENDIAN);
    if (threads > 0)
      records.push({
        pid: Number(field(PROCESS_RECORD.pid) & LOW_32_BITS),
        parent: Number(field(PROCESS_RECORD.parent) & LOW_32_BITS),
        born: field(PROCESS_RECORD.created),
        privateBytes: Number(field(PROCESS_RECORD.privateBytes)),
        threads,
      });
    const next = view.getUint32(at + PROCESS_RECORD.next, LITTLE_ENDIAN);
    if (next === 0) break;
    at += next;
  }
  return records;
}

/** How many cores: one record of `RelationProcessorCore` for each, in every processor group. */
export function coresOf(records: Uint8Array, used: number): number {
  const view = viewOf(records);
  let cores = 0;
  for (let at = 0; at + RECORD_HEAD.length <= used; ) {
    const size = view.getUint32(at + RECORD_HEAD.size, LITTLE_ENDIAN);
    // A record without a size would never end: the buffer is not one of records.
    if (size === 0) return 0;
    if (view.getUint32(at + RECORD_HEAD.relationship, LITTLE_ENDIAN) === RELATION_PROCESSOR_CORE)
      cores++;
    at += size;
  }
  return cores;
}

/** What the machine has and what is left of it, in bytes: physical memory, then the commit limit of the system. */
export function machineOf(information: Uint8Array): {
  memory: number;
  physical: Room;
  commit: Room;
} {
  const view = viewOf(information);
  const field = (offset: number) => Number(view.getBigUint64(offset, LITTLE_ENDIAN));
  const page = field(PERFORMANCE.pageSize);
  const commitLimit = field(PERFORMANCE.commitLimit);
  const physical = field(PERFORMANCE.physicalTotal) * page;
  return {
    memory: physical,
    physical: { size: physical, left: field(PERFORMANCE.physicalAvailable) * page },
    commit: {
      size: commitLimit * page,
      left: Math.max(0, commitLimit - field(PERFORMANCE.commitTotal)) * page,
    },
  };
}

/** The program as POSIX systems tell it, so one pattern of the domain names an agent on every system. */
export function programName(path: string): string {
  return path.replaceAll("\\", "/").replace(/\.exe$/i, "");
}

/** The statuses of an open for writing that say why it cannot be had (ntstatus.h). */
export const STATUS_ACCESS_DENIED = 0xc0000022;
export const STATUS_SHARING_VIOLATION = 0xc0000043;
export const STATUS_MEDIA_WRITE_PROTECTED = 0xc00000a2;

const STATUS_VERDICT: ReadonlyMap<number, WriteVerdict> = new Map([
  [STATUS_ACCESS_DENIED, "refused"],
  [STATUS_MEDIA_WRITE_PROTECTED, "refused"],
  [STATUS_SHARING_VIOLATION, "held"],
]);

/** What the status of an open for writing says: success, a path that is not there and any other status say nothing. */
export const verdictOfStatus = (status: number): WriteVerdict =>
  STATUS_VERDICT.get(status) ?? "unknown";
