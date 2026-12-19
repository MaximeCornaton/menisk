import {
  type Contained,
  type Container,
  type Containers,
  type JobContainer,
  NOT_FOUND,
  NoContainer,
  type Running,
} from "../../domain/container.ts";
import { BYTES_PER_GB } from "../../domain/machine.ts";
import type { ProcessIdentity } from "../../domain/processes.ts";
import type { Environment } from "../../domain/workers.ts";
import { NoAnswer } from "../no-answer.ts";
import { Job } from "./job.ts";

/** Milliseconds between two looks at what is left of a job being ended. */
const RECHECK = 50;
/** The status a shell gives for a command that does not exist. */

export interface WindowsReads {
  startOf(pid: number): string | undefined;
  memoryOf(pid: number): number;
}

/** What a started job needs of its container: the members, their memory, and one step of their end. */
interface Reads {
  memory(container: Container, wrapper: ProcessIdentity): number;
  /** Ends every member that is left; how many there were. */
  end(container: Container, wrapper: ProcessIdentity): number;
}

/**
 * Containers on Windows: one Job Object for the whole `menisk run`, which the kernel ends with its wrapper.
 * `enter` creates it and puts the wrapper in it as the very first act, before any process is started: Bun
 * creates a job of its own on the first one, and a wrapper that joins after it is below that one, which
 * closes with the wrapper and takes with it what the command left behind. The job has no guard, and no
 * breakaway: nothing leaves it.
 */
export function windowsContainers(reads: WindowsReads): Containers {
  let entered = false;
  let mine: { name: string; job: Job } | undefined;
  let refused = "Windows has not been asked for a job";

  /**
   * Runs `use` on the job of a container: this wrapper's own handle, or one opened by name to read and
   * closed at once, so that none is held across a database call and none outlives its wrapper. A job that
   * cannot be opened is not told, never "none".
   */
  function within<T>(container: Container, use: (job: Job) => T): T {
    if (container.kind !== "job") throw new NoAnswer("this system has no session of that kind");
    const ours = mine?.name === container.name ? mine.job : undefined;
    const job = ours ?? Job.open(container.name);
    if (!job) throw new NoAnswer("Windows does not open the job");
    try {
      return use(job);
    } finally {
      if (!ours) job.close();
    }
  }

  /** The wrapper is a member for as long as the job is its own: a list without it is a job that was left. */
  const withoutWrapper = (all: number[], wrapper: ProcessIdentity): number[] =>
    all.includes(wrapper.pid) ? all.filter((pid) => pid !== wrapper.pid) : [];

  const members = (container: Container, wrapper: ProcessIdentity): number[] =>
    within(container, (job) => withoutWrapper(job.pids(), wrapper));

  const memory = (container: Container, wrapper: ProcessIdentity): number =>
    members(container, wrapper).reduce((sum, pid) => sum + reads.memoryOf(pid), 0) / BYTES_PER_GB;

  const end = (container: Container, wrapper: ProcessIdentity): number =>
    within(container, (job) => {
      const left = withoutWrapper(job.pids(), wrapper);
      job.terminate(left);
      return left.length;
    });

  return {
    enter() {
      if (entered) return;
      entered = true;
      const name = `Local\\menisk-${crypto.randomUUID()}`;
      const job = Job.create(name);
      if (!job) {
        refused = "Windows made no job";
        return;
      }
      if (!(job.killOnClose(true) && job.join())) {
        job.close();
        refused = "Windows did not let this program join a job";
        return;
      }
      mine = { name, job };
    },
    leave() {
      // Before the end is written: what the command left behind lives, as it does on the other systems.
      mine?.job.killOnClose(false);
    },
    // A console reaches a command through the job it shares with it: no other way to keep.
    hasTerminal: () => false,
    async start(command, env) {
      if (!mine) throw new NoContainer(refused);
      return startInJob(reads, mine.name, command, env, { memory, end });
    },
    members,
    memory,
    stop: (container, wrapper) => void end(container, wrapper),
  };
}

/**
 * The command is started in the job of the wrapper: it is a member by being its child. It is not held
 * back for `release`: the wrapper dies with the job, so a command that is not recorded yet cannot be
 * left behind, and what holds the place of the job is the wrapper itself.
 */
function startInJob(
  reads: WindowsReads,
  name: string,
  command: readonly string[],
  env: Environment,
  job: Reads,
): Contained {
  const wrapper: ProcessIdentity = { pid: process.pid, born: reads.startOf(process.pid) ?? "" };
  const container: JobContainer = { kind: "job", name };
  let said: string | undefined;
  let child: Bun.Subprocess<"inherit", "inherit", "inherit"> | undefined;
  try {
    child = Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"], env });
    // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
    child.unref();
  } catch (error) {
    // As the guard of the other systems tells it to the wrapper, which prints it.
    said = (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ");
  }
  const running: Running = {
    exited: child ? child.exited : Promise.resolve(NOT_FOUND),
    said: () => said,
    measure: () => job.memory(container, wrapper),
    // Windows gives a command no signal to receive: it is ended or it is not.
    forward: () => {},
    stop: async (grace) => {
      const deadline = Date.now() + grace;
      while (job.end(container, wrapper) > 0 && Date.now() < deadline) await Bun.sleep(RECHECK);
    },
    stopGroup: async () => {
      child?.kill();
    },
    detach: () => {},
  };
  return {
    ...running,
    container,
    command: wrapper,
    release: () => {},
    abort: () => {
      try {
        job.end(container, wrapper);
      } catch {
        child?.kill();
      }
    },
  };
}
