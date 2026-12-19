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
import { ancestorsOf, type WindowsReads } from "./ancestors.ts";
import { Job } from "./job.ts";

/** Milliseconds between two looks at what is left of a job being ended. */
const RECHECK = 50;
/** Milliseconds between two looks at the process that started this wrapper. */
const WATCH = 500;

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

  /** Read on the handles the job checked, never on a pid alone. */
  const memory = (container: Container, wrapper: ProcessIdentity): number =>
    within(container, (job) => job.memoryOf(withoutWrapper(job.pids(), wrapper))) / BYTES_PER_GB;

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
    // The command shares the console of its wrapper: a container takes no terminal from it.
    hasTerminal: () => false,
    abandoned: () => ownerGone(reads),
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
 * The command of a job that has its own place. `start` only prepares it, as the other systems do: nothing runs
 * before `release`, so a place that is held is a place whose command has not run, and an `abort` means that it
 * never will. The command is started by `release`, from the wrapper, which is already in the job: it is a
 * member by being its child, and so is all that it starts.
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
  let ended: (status: number | undefined) => void = () => {};
  const exited = new Promise<number | undefined>((resolve) => {
    ended = resolve;
  });
  const running: Running = {
    exited,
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
    release() {
      if (child || said !== undefined) return;
      try {
        child = Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"], env });
        // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
        child.unref();
        void child.exited.then(ended);
      } catch (error) {
        // As the guard of the other systems tells it to the wrapper, which prints it.
        said = (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ");
        ended(NOT_FOUND);
      }
    },
    abort() {
      // It never runs: if it did start, everything it holds goes.
      said ??= "";
      try {
        job.end(container, wrapper);
      } catch {
        child?.kill();
      }
    },
  };
}

/**
 * Settles when anything above this wrapper has ended. An agent on Windows cancels a command by ending the shell
 * that runs `menisk run` (TerminateProcess on that process alone), and Git Bash keeps a process of its own between
 * that shell and the wrapper: neither the wrapper nor its job end with it. One rule: a wrapper that lost any of
 * the processes it was started from stops, like a hangup. The ancestors are read once, from the wrapper up, while
 * they live; one whose start cannot be read, or that is younger than its child (its pid was reused), ends the list.
 */
function ownerGone(reads: WindowsReads): Promise<void> {
  const owners = ancestorsOf(process.pid, reads);
  return new Promise<void>((resolve) => {
    if (owners.length === 0) return;
    const watching = setInterval(() => {
      if (owners.every(({ pid, born }) => reads.startOf(pid) === born)) return;
      clearInterval(watching);
      resolve();
    }, WATCH);
    // Watching must not keep a wrapper alive that has finished its work.
    watching.unref();
  });
}
