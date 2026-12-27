import { dlopen, FFIType } from "bun:ffi";
import type { ProcessMemory } from "../../domain/memory.ts";
import { MICROSECONDS_PER_SECOND } from "../../domain/units.ts";
import { NoAnswer } from "../no-answer.ts";

const { i32, u32, u64, ptr } = FFIType;
const { symbols: libproc } = dlopen("/usr/lib/libproc.dylib", {
  proc_listallpids: { args: [ptr, i32], returns: i32 },
  proc_pidinfo: { args: [i32, i32, u64, ptr, i32], returns: i32 },
  proc_pidpath: { args: [i32, ptr, u32], returns: i32 },
  proc_pid_rusage: { args: [i32, i32, ptr], returns: i32 },
});

/** `struct proc_bsdshortinfo` of <sys/proc_info.h>: any process, whoever owns it. */
const SHORT_INFO = { flavor: 13, size: 64, parent: 4 };
/** `struct proc_bsdinfo` of <sys/proc_info.h>: only the processes of the same user. */
const FULL_INFO = { flavor: 3, size: 136, flags: 0, startSeconds: 120, startMicroseconds: 128 };
/** `PROC_FLAG_INEXIT` of <sys/proc_info.h>. */
const LEAVING = 4;
/**
 * `struct proc_vnodepathinfo` of <sys/proc_info.h>: the folder of the process (`pvi_cdir`) then its root. Each is a
 * `vnode_info` of 152 bytes then the path, `MAXPATHLEN` bytes; only the processes of the same user.
 */
const FOLDER_INFO = { flavor: 9, size: 2352, path: 152, pathLength: 1024 };
/** `struct rusage_info_v0` of <sys/resource.h>. */
const RUSAGE = { flavor: 0, size: 96, footprint: 72 };
/** PROC_PIDPATHINFO_MAXSIZE of <sys/proc_info.h>. */
const LONGEST_PATH = 4096;
export const LITTLE_ENDIAN = true;
const END_OF_TEXT = 0;

/** The pid of every process, those that ended and were not read by their parent included. */
export function allPids(): Int32Array {
  // Twice what there is now: a full list may have lost its end.
  const pids = new Int32Array(2 * Math.max(0, libproc.proc_listallpids(null, 0)));
  const count = libproc.proc_listallpids(pids, pids.byteLength);
  if (count <= 0 || count === pids.length) throw new NoAnswer("macOS does not list the processes");
  return pids.subarray(0, count);
}

/** Undefined for a process that has ended, even when its parent has not read its exit code yet. */
export function parentOf(pid: number): number | undefined {
  return infoOf(pid, SHORT_INFO)?.getUint32(SHORT_INFO.parent, LITTLE_ENDIAN);
}

/** Epoch microseconds; undefined for a process that has ended, or of another user. */
export function startOf(pid: number): bigint | undefined {
  const info = infoOf(pid, FULL_INFO);
  if (!info) return undefined;
  const seconds = info.getBigUint64(FULL_INFO.startSeconds, LITTLE_ENDIAN);
  return epochMicroseconds(seconds, info.getBigUint64(FULL_INFO.startMicroseconds, LITTLE_ENDIAN));
}

/** Whether it is on its way out: it runs nothing any more, and still has its memory. False for one of another user. */
export function isLeaving(pid: number): boolean {
  const flags = infoOf(pid, FULL_INFO)?.getUint32(FULL_INFO.flags, LITTLE_ENDIAN) ?? 0;
  return (flags & LEAVING) !== 0;
}

/** The one scale of the moments of macOS that are compared: a start of a process and the boot of the machine. */
export function epochMicroseconds(seconds: bigint, microseconds: bigint): bigint {
  return seconds * MICROSECONDS_PER_SECOND + microseconds;
}

/** The file of its program, empty when macOS does not tell. */
export function pathOf(pid: number): string {
  const path = new Uint8Array(LONGEST_PATH);
  return new TextDecoder().decode(path.subarray(0, libproc.proc_pidpath(pid, path, path.length)));
}

/** The folder it works in, as macOS reports it (`/private/var/...` for what was made under `/var/...`). Undefined for a process that has ended, or of another user. */
export function folderOf(pid: number): string | undefined {
  const info = infoOf(pid, FOLDER_INFO);
  if (!info) return undefined;
  const path = new Uint8Array(info.buffer, FOLDER_INFO.path, FOLDER_INFO.pathLength);
  return new TextDecoder().decode(path.subarray(0, path.indexOf(END_OF_TEXT)));
}

/**
 * What Activity Monitor shows. macOS refuses it of another user's process, and of a setuid program of this user
 * (`top`, `sudo`). A refusal and an end are told apart by what it says of any process that lives: its parent.
 */
export function memoryOf(pid: number): ProcessMemory {
  const usage = new Uint8Array(RUSAGE.size);
  if (libproc.proc_pid_rusage(pid, RUSAGE.flavor, usage) !== 0) {
    return { kind: parentOf(pid) === undefined ? "ended" : "untold" };
  }
  const bytes = new DataView(usage.buffer).getBigUint64(RUSAGE.footprint, LITTLE_ENDIAN);
  return { kind: "told", bytes: Number(bytes) };
}

function infoOf(pid: number, { flavor, size }: { flavor: number; size: number }) {
  const info = new Uint8Array(size);
  const read = libproc.proc_pidinfo(pid, flavor, 0, info, size);
  return read === size ? new DataView(info.buffer) : undefined;
}
