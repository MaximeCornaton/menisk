import { bundleOf } from "./bundle.ts";
import { gbOf, type JobMemory } from "./memory.ts";

/** A process of the machine that holds memory: `path` is the file of its program, empty when the system does not tell. */
export interface Resident {
  pid: number;
  path: string;
  /** What it was listed with. */
  gb: number;
  /** Whether this user may not read it: its figure is then the one of the system's own tool (see `OthersMemory`). */
  others: boolean;
}

/** Bytes by pid, as the system's own tool tells them of the processes that this user may not read. */
export type OthersMemory = ReadonlyMap<number, number>;

/** The program outside the queue that holds more than all the jobs of the queue. */
export interface Holder {
  /** As it may be shown anywhere; null when there is no name to show. */
  name: string | null;
  /** The pid of its largest process. */
  pid: number;
  processes: number;
  /** GB its processes hold together. */
  used: number;
  /** Whether it is a program of macOS that runs for the system: only an administrator can stop it. */
  system: boolean;
}

/** Where macOS keeps what runs for the system. Its apps, which a person opens, are in `/System/Applications/`. */
const FOLDERS_OF_MACOS = ["/System/Library/", "/usr/libexec/", "/usr/sbin/", "/sbin/"] as const;

const runsForMacos = ({ others, path }: Resident): boolean =>
  others && FOLDERS_OF_MACOS.some((folder) => path.startsWith(folder));

/**
 * A name is a text from outside that a person and an agent read: nothing of it can end a line, hide a word or go on.
 * Some letters are invisible (U+3164): they are no more letters here than a line break.
 */
const NOT_SHOWN = /\p{Default_Ignorable_Code_Point}|[^\p{L}\p{Nd} ._+-]/gu;
const LONGEST_NAME = 32;
const A_LETTER = /\p{L}/u;
/** As installers name a file (`versions/2.1.290`, `v2.1.290`, `2.1.290-beta.1`). */
const A_VERSION = /^v?\d+(\.\d+)+([-+_].*)?$/i;

/** That of the outermost bundle, else of the file; null when it says nothing: no letter, or a version. */
function nameOf(path: string): string | null {
  const file = bundleOf(path)?.name ?? path.slice(path.lastIndexOf("/") + 1);
  const shown = file.normalize("NFC").replace(NOT_SHOWN, "?");
  return A_LETTER.test(shown) && !A_VERSION.test(shown)
    ? [...shown].slice(0, LONGEST_NAME).join("")
    : null;
}

/**
 * One program is one file, or the bundle it is in, whatever its name and its parents. A process whose file cannot be
 * read is alone: two of them may be anything.
 */
const programOf = ({ pid, path }: Resident): string | number =>
  path === "" ? pid : (bundleOf(path)?.path ?? path);

function told(processes: readonly Resident[], used: number): Holder | undefined {
  const [largest] = processes.toSorted((a, b) => b.gb - a.gb);
  return (
    largest && {
      name: nameOf(largest.path),
      pid: largest.pid,
      processes: processes.length,
      used,
      system: processes.every(runsForMacos),
    }
  );
}

/**
 * The program that holds most outside the queue's `family`, if it holds more than the `jobsGb` of all the running
 * jobs. What a process counts for is the smaller of the figure it was listed with and of what `memoryOfThese`, the
 * measure of the jobs, tells, and the listed one where that measure may not read it (`others`): so the listed sum of
 * a program bounds what is kept of it. Programs are read by falling bound,
 * until none left can pass the best one read, or the jobs, and a program is left as soon as what is read of it, with
 * the bound of the rest, cannot pass them either: what is named is the largest, always. A process that needs
 * nothing any more, one that ended included, is not counted.
 */
export function holderOf(
  processes: readonly Resident[],
  family: ReadonlySet<number>,
  jobsGb: number,
  memoryOfThese: (pids: readonly number[]) => JobMemory,
): Holder | undefined {
  const outside = processes.filter(({ pid }) => !family.has(pid));
  const programs = [...Map.groupBy(outside, programOf).values()]
    .map((listed) => ({ listed, bound: gbOf(listed) }))
    .sort((a, b) => b.bound - a.bound);
  let largest: readonly Resident[] = [];
  let toPass = jobsGb;
  for (const { listed, bound } of programs) {
    if (bound <= toPass) break;
    const read: Resident[] = [];
    /** What the program can still come to: each reading takes off what the listing told too much. */
    let reachable = bound;
    for (const one of listed) {
      if (reachable <= toPass) break;
      const exact = memoryOfThese([one.pid]);
      const gb = one.others && !exact.complete ? one.gb : Math.min(one.gb, exact.gb);
      reachable -= one.gb - gb;
      if (gb > 0) read.push({ ...one, gb });
    }
    const gb = gbOf(read);
    if (gb > toPass) [largest, toPass] = [read, gb];
  }
  return told(largest, toPass);
}
