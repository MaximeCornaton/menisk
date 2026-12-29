import { bundleOf } from "./bundle.ts";
import type { ProcessMemory } from "./memory.ts";
import { BYTES_PER_GB } from "./units.ts";

/** A process of the machine that holds memory: `path` is the file of its program, empty when the system does not tell. */
export interface Resident {
  pid: number;
  path: string;
  bytes: number;
}

/** The program outside the queue that holds more than all the jobs of the queue. */
export interface Holder {
  /** As it may be shown anywhere; null for a program with no name. */
  name: string | null;
  /** The pid of its largest process. */
  pid: number;
  processes: number;
  /** GB its processes hold together. */
  used: number;
}

/** A name is a text from outside that a person and an agent read: nothing of it can end a line, hide a word or go on. */
const NOT_OF_A_NAME = /[^\p{L}\p{Nd} ._+-]/gu;
const LONGEST_NAME = 32;
const A_LETTER = /\p{L}/u;

/** That of the outermost bundle, else of the file; none without a letter, as a version is (`versions/2.1.290`). */
function nameOf(path: string): string | undefined {
  const name = bundleOf(path)?.name ?? path.slice(path.lastIndexOf("/") + 1);
  return A_LETTER.test(name) ? name : undefined;
}

/** One program, whatever the parents. A process with no name is alone: two of them may be anything. */
const programOf = ({ pid, path }: Resident): string | number =>
  nameOf(path) === undefined ? pid : (bundleOf(path)?.path ?? path);

const bytesOf = (processes: readonly Resident[]): number =>
  processes.reduce((sum, one) => sum + one.bytes, 0);

function told(processes: readonly Resident[]): Holder | undefined {
  const [largest] = processes.toSorted((a, b) => b.bytes - a.bytes);
  if (!largest) return undefined;
  const name = nameOf(largest.path)?.normalize("NFC").replace(NOT_OF_A_NAME, "?");
  return {
    name: name === undefined ? null : [...name].slice(0, LONGEST_NAME).join(""),
    pid: largest.pid,
    processes: processes.length,
    used: bytesOf(processes) / BYTES_PER_GB,
  };
}

/**
 * The program that holds most outside the queue's `family`, if it holds more than the `jobsGb` of all the running
 * jobs. Programs are ranked by the figures listed; the first alone is read again with `memoryOf`, the measure of the
 * jobs, each process counting for the smaller figure: memory its processes share is not what names it.
 */
export function holderOf(
  processes: readonly Resident[],
  family: ReadonlySet<number>,
  jobsGb: number,
  memoryOf: (pid: number) => ProcessMemory,
): Holder | undefined {
  const outside = processes.filter(({ pid }) => !family.has(pid));
  const [most = []] = [...Map.groupBy(outside, programOf).values()].sort(
    (a, b) => bytesOf(b) - bytesOf(a),
  );
  const again = most.flatMap((one) => {
    const memory = memoryOf(one.pid);
    return memory.kind === "told" ? { ...one, bytes: Math.min(one.bytes, memory.bytes) } : [];
  });
  const holder = told(again);
  return holder && holder.used > jobsGb ? holder : undefined;
}
