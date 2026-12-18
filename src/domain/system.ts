import type { Hardware } from "./machine.ts";
import type { ProcessIdentity } from "./processes.ts";
import type { Pressure } from "./queue.ts";

/** Everything Menisk asks of the system it runs on, answered by macOS, Linux and Windows alike. */
export interface System {
  /** Every process that lives. Throws `NoAnswer` when the system does not list them. */
  pids(): readonly number[];
  /** Undefined for a process that has ended, even when its parent has not read its exit code yet. */
  parentOf(pid: number): number | undefined;
  /** When it started, as a text that never names another process, even after a reboot. Undefined for a process that has ended. */
  startOf(pid: number): string | undefined;
  /**
   * The processes that outlived `root`, which has ended, and that it had created: the system lets a process
   * live on when its parent ends (Windows does, below the first child; macOS and Linux give them to init, so
   * they are not told apart and the answer is empty). Every pid answered lives now.
   */
  survivorsOf(root: ProcessIdentity): readonly number[];
  /** The file of its program, empty when the system does not tell. */
  pathOf(pid: number): string;
  /** Bytes it needs, swapped or compressed memory included. 0 for a process that has ended. */
  memoryOf(pid: number): number;
  /**
   * Creates a process below the screen in priority: `start` gets the words to run and creates it. What a
   * process creates inherits its priority, so this is the only moment that holds for the whole tree.
   */
  lowPriority<T>(command: readonly string[], start: (words: readonly string[]) => T): T;
  /** Throws `NoAnswer` when the system does not tell. */
  hardware(): Hardware;
  /** Throws `NoAnswer` when the system does not tell. */
  pressure(): Pressure;
}
