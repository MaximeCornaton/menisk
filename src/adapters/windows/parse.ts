import type { Room } from "../../domain/room.ts";

/** What the Win32 calls write, read as the 64-bit layouts Microsoft Learn documents. Pure: tested on recorded bytes. */
const LITTLE_ENDIAN = true;
const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** `PROCESS_BASIC_INFORMATION` (winternl.h): `InheritedFromUniqueProcessId` follows five 8-byte fields. */
export const BASIC_INFORMATION = { size: 48, parent: 40 };
/** `PROCESS_MEMORY_COUNTERS_EX` (psapi.h): `cb` first, `PrivateUsage` last. */
export const MEMORY_COUNTERS = { size: 80, privateUsage: 72 };
/** `PERFORMANCE_INFORMATION` (psapi.h). The counts are in pages. */
export const PERFORMANCE = {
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

/** WaitForSingleObject on a process: signaled once it has ended, even while handles keep its object. */
const WAIT_OBJECT_0 = 0;
export const hasEnded = (waited: number): boolean => waited === WAIT_OBJECT_0;

/** The array of `K32EnumProcesses`: a DWORD per process, `used` bytes of it written. */
export function pidsOf(bytes: Uint8Array, used: number): number[] {
  const view = viewOf(bytes);
  return Array.from({ length: Math.floor(used / 4) }, (_, n) =>
    view.getUint32(n * 4, LITTLE_ENDIAN),
  );
}

/** A list that fills its buffer may have lost its end. */
export const mayBeCut = (used: number, size: number): boolean => used >= size;

/** The creation time of `GetProcessTimes`: the first FILETIME, 100 ns since 1601. */
export function creationOf(time: Uint8Array): bigint {
  return viewOf(time).getBigUint64(0, LITTLE_ENDIAN);
}

export function parentFrom(information: Uint8Array): number {
  return Number(
    viewOf(information).getBigUint64(BASIC_INFORMATION.parent, LITTLE_ENDIAN) & 0xffffffffn,
  );
}

/**
 * Windows never gives a child to another parent and gives a pid again: the parent a child names is its own
 * only if it was created before it, or in the same tick of the clock (a child may start as fast as that).
 * A parent that cannot be told (ended, or not ours to open) is no parent.
 */
export function parentIfOlder(
  parent: number,
  parentBorn: bigint | undefined,
  born: bigint,
): number {
  return parentBorn !== undefined && parentBorn <= born ? parent : 0;
}

/** `OpenProcess` fails with this when the process exists and is not ours to open (an elevated one). */
const ERROR_ACCESS_DENIED = 5;

/** Why `OpenProcess` gave no handle (`GetLastError`): only "no such process" means it has ended. */
export const whyNoHandle = (error: number): "denied" | "gone" =>
  error === ERROR_ACCESS_DENIED ? "denied" : "gone";

/** Private bytes: the commit charge of the process, in RAM or in the pagefile. */
export function privateBytes(counters: Uint8Array): number {
  return Number(viewOf(counters).getBigUint64(MEMORY_COUNTERS.privateUsage, LITTLE_ENDIAN));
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

/**
 * `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` (winnt.h, 64-bit): the limit flags are the third field of the
 * basic information that opens it, after two 8-byte time limits.
 */
export const EXTENDED_LIMIT = { size: 144, flags: 16 };
export const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

/** `JOBOBJECT_BASIC_PROCESS_ID_LIST`: two DWORDs, then one pointer-sized number for each process. */
const PID_LIST = { assigned: 0, listed: 4, first: 8 };

/** How many bytes ask for `count` processes of a job. */
export const pidListSize = (count: number): number => PID_LIST.first + count * 8;

/** The processes a job lists, and how many it holds: more than listed when the buffer was too small. */
export function pidsInJob(bytes: Uint8Array): { pids: number[]; assigned: number } {
  const view = viewOf(bytes);
  const listed = view.getUint32(PID_LIST.listed, LITTLE_ENDIAN);
  return {
    assigned: view.getUint32(PID_LIST.assigned, LITTLE_ENDIAN),
    pids: Array.from({ length: listed }, (_, n) =>
      Number(view.getBigUint64(PID_LIST.first + n * 8, LITTLE_ENDIAN) & 0xffffffffn),
    ),
  };
}

/** The name of a job as Windows reads it: UTF-16, ended by a zero. */
export function wideName(name: string): Uint16Array {
  const text = new Uint16Array(name.length + 1);
  for (let at = 0; at < name.length; at++) text[at] = name.charCodeAt(at);
  return text;
}
