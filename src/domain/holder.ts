import { bundleOf } from "./bundle.ts";
import { BYTES_PER_GB } from "./units.ts";

/** A process of the machine that holds memory the system tells of. */
export interface Resident {
  pid: number;
  /** The file of its program, empty when the system does not tell. */
  path: string;
  bytes: number;
}

/** The program outside the queue that holds more than all the jobs of the queue. */
export interface Holder {
  /** As it may be shown anywhere (`shownName`); null when the system does not name it. */
  name: string | null;
  /** The pid of its largest process. */
  pid: number;
  processes: number;
  /** GB its processes hold together. */
  used: number;
}

/** A name is a text from outside that a person and an agent read: nothing of it can end a line or hide a word. */
const NOT_OF_A_NAME = /[^\p{L}\p{Nd} ._+-]/gu;

const shownName = (path: string): string =>
  (bundleOf(path)?.name ?? path.slice(path.lastIndexOf("/") + 1))
    .normalize("NFC")
    .replace(NOT_OF_A_NAME, "?");

/**
 * What makes one program: the outermost bundle, else the program file, whatever the parents. A process of a program
 * the system does not name is alone: two of them may be anything.
 */
const programOf = ({ pid, path }: Resident): string | number =>
  bundleOf(path)?.path ?? (path || pid);

function summed(processes: readonly Resident[]): Holder[] {
  const largestFirst = processes.toSorted((a, b) => b.bytes - a.bytes);
  return [...Map.groupBy(largestFirst, programOf).values()].flatMap((own) => {
    const [largest] = own;
    if (!largest) return [];
    return {
      name: largest.path ? shownName(largest.path) : null,
      pid: largest.pid,
      processes: own.length,
      used: own.reduce((sum, one) => sum + one.bytes, 0) / BYTES_PER_GB,
    };
  });
}

/**
 * The program that holds most outside the queue's `family`, if it holds more than the `jobsGb` of all the running
 * jobs together: it answers "is it the queue?". Else nobody.
 */
export function holderOf(
  processes: readonly Resident[],
  family: ReadonlySet<number>,
  jobsGb: number,
): Holder | undefined {
  const [most] = summed(processes.filter(({ pid }) => !family.has(pid))).sort(
    (a, b) => b.used - a.used,
  );
  return most && most.used > jobsGb ? most : undefined;
}
