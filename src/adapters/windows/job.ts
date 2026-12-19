import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";
import {
  EXTENDED_LIMIT,
  JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
  pidListSize,
  pidsInJob,
  wideName,
} from "./parse.ts";
import { privateBytesOfHandle } from "./win32.ts";

const { i32, u32, u64, ptr } = FFIType;
// A HANDLE is not an address: u64, never ptr (Bun's FFI documentation).
const { symbols: kernel32 } = dlopen("kernel32.dll", {
  CreateJobObjectW: { args: [ptr, ptr], returns: u64 },
  OpenJobObjectW: { args: [u32, i32, ptr], returns: u64 },
  SetInformationJobObject: { args: [u64, i32, ptr, u32], returns: i32 },
  QueryInformationJobObject: { args: [u64, i32, ptr, u32, ptr], returns: i32 },
  AssignProcessToJobObject: { args: [u64, u64], returns: i32 },
  IsProcessInJob: { args: [u64, u64, ptr], returns: i32 },
  OpenProcess: { args: [u32, i32, u32], returns: u64 },
  TerminateProcess: { args: [u64, u32], returns: i32 },
  CloseHandle: { args: [u64], returns: i32 },
  GetCurrentProcess: { args: [], returns: u64 },
});

const JOB_OBJECT_QUERY = 0x4;
const PROCESS_TERMINATE = 0x1;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const BASIC_PROCESS_ID_LIST = 3;
const EXTENDED_LIMIT_INFORMATION = 9;
const FIRST_LIST = 64;
/** The status of a process that this program ended: any, since nobody reads it. */
const ENDED_BY_US = 1;

/** A Job Object by its handle: the creator of it, or a reader who opened it by name. */
export class Job {
  readonly #handle: bigint;

  private constructor(handle: bigint) {
    this.#handle = handle;
  }

  /** Undefined when Windows makes none. */
  static create(name: string): Job | undefined {
    const handle = BigInt(kernel32.CreateJobObjectW(null, wideName(name)));
    return handle === 0n ? undefined : new Job(handle);
  }

  /** To read its members: undefined when it cannot be opened (it is gone, or of another logon session). */
  static open(name: string): Job | undefined {
    const handle = BigInt(kernel32.OpenJobObjectW(JOB_OBJECT_QUERY, 0, wideName(name)));
    return handle === 0n ? undefined : new Job(handle);
  }

  /** Whether the processes of the job end when its last handle closes (what a killed wrapper does). */
  killOnClose(on: boolean): boolean {
    const information = new Uint8Array(EXTENDED_LIMIT.size);
    new DataView(information.buffer).setUint32(
      EXTENDED_LIMIT.flags,
      on ? JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE : 0,
      true,
    );
    return (
      kernel32.SetInformationJobObject(
        this.#handle,
        EXTENDED_LIMIT_INFORMATION,
        information,
        information.length,
      ) !== 0
    );
  }

  /** This very process joins it (nested under the job it is in already, if any). */
  join(): boolean {
    return (
      kernel32.AssignProcessToJobObject(this.#handle, BigInt(kernel32.GetCurrentProcess())) !== 0
    );
  }

  /** The pid of every process in it now. Throws `NoAnswer` when Windows does not tell, which is never "none". */
  pids(): number[] {
    for (let room = FIRST_LIST; ; ) {
      const list = new Uint8Array(pidListSize(room));
      const told =
        kernel32.QueryInformationJobObject(
          this.#handle,
          BASIC_PROCESS_ID_LIST,
          list,
          list.length,
          null,
        ) !== 0;
      const found = pidsInJob(list);
      // A list too long for the buffer fails, says how many there are and holds what fits: ask with room.
      if (found.assigned > found.pids.length) room = found.assigned + FIRST_LIST;
      else if (told) return found.pids;
      else throw new NoAnswer("Windows does not list the job");
    }
  }

  /**
   * Runs `use` on each of these pids that is a member of this job, through one handle that is opened, checked
   * with `IsProcessInJob` and closed: a pid that is another process now, or that is not a member, is skipped.
   */
  #eachMember(pids: readonly number[], access: number, use: (handle: bigint) => void): void {
    for (const pid of pids) {
      const target = BigInt(
        kernel32.OpenProcess(access | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid),
      );
      if (target === 0n) continue;
      try {
        const inside = new Uint32Array(1);
        if (kernel32.IsProcessInJob(target, this.#handle, inside) !== 0 && inside[0] !== 0)
          use(target);
      } finally {
        kernel32.CloseHandle(target);
      }
    }
  }

  /** Ends each of these members of this job, by its handle: a pid that is another process now is never hit. */
  terminate(pids: readonly number[]): void {
    this.#eachMember(pids, PROCESS_TERMINATE, (target) =>
      kernel32.TerminateProcess(target, ENDED_BY_US),
    );
  }

  /** Bytes of private memory that these members of this job hold, read on the handle that was checked. */
  memoryOf(pids: readonly number[]): number {
    let bytes = 0;
    this.#eachMember(pids, 0, (target) => {
      bytes += privateBytesOfHandle(target);
    });
    return bytes;
  }

  close(): void {
    kernel32.CloseHandle(this.#handle);
  }
}
