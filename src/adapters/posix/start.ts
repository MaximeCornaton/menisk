import { closeSync, constants, openSync } from "node:fs";
import {
  type Contained,
  type Container,
  NoContainer,
  PROTOCOL,
  type Running,
} from "../../domain/container.ts";
import { PassedThrough } from "../../domain/exits.ts";
import { type JobMemory, memoryOfProcesses, type ProcessMemory } from "../../domain/memory.ts";
import { Roster } from "../../domain/processes.ts";
import type { Environment } from "../../domain/workers.ts";
import { NoAnswer } from "../no-answer.ts";
import { climb, signalTo, unlistedOnce } from "../stop.ts";
import { within } from "../within.ts";
import { Channel } from "./channel.ts";
import { insideOf, leaderOnly, membersOf, type SessionReads, sessionSteps } from "./sessions.ts";

/** Milliseconds a guard has to say it is ready: a compiled one takes about 25 and a busy machine more. */
const READY_WAIT = 10_000;
/**
 * What starts the guard: its output and errors move to 4 and 5, where it finds them to give to the command,
 * and its own are /dev/null until the protocol is proven. A program that is not a guard (an older menisk
 * printing its help for a command it does not know) must not write on the job's streams. The shell becomes
 * the guard by `exec`, so the process is the same.
 */
const WITHOUT_THE_JOB_STREAMS = 'exec "$@" 4>&1 5>&2 >/dev/null 2>&1';

export interface PosixReads extends SessionReads {
  memoryOf(pid: number): ProcessMemory;
}

/** What the members of a job need, the guard apart. */
export function memoryOfMembers(reads: PosixReads, container: Container): JobMemory {
  return memoryOfProcesses(membersOf(reads, container), reads.memoryOf);
}

/** True when this program has a controlling terminal: opening it fails where there is none. */
export function hasTerminal(): boolean {
  try {
    closeSync(openSync("/dev/tty", constants.O_RDONLY | constants.O_NOCTTY));
    return true;
  } catch {
    return false;
  }
}

/**
 * How this very program is started: the compiled file, or the script of the sources through the same runtime
 * and the flags of its shebang (no .env and no bunfig of the folder it runs in).
 */
function programOfTheGuard(): string[] {
  const script = process.argv[1] ?? "";
  return script.startsWith("/$bunfs/")
    ? [process.execPath]
    : [process.execPath, "--no-env-file", "--config=/dev/null", script];
}

/**
 * Starts the command behind a guard that leads a new session, and returns once the guard is ready: it
 * has not started the command, which waits for `release`. Without the guard (the program was replaced
 * or removed, or speaks another protocol) there is no container.
 */
export async function startInSession(
  reads: PosixReads,
  command: readonly string[],
  env: Environment,
  folder: string,
): Promise<Contained> {
  let guard: Bun.Subprocess<"inherit", "inherit", "inherit">;
  try {
    guard = Bun.spawn(
      [
        "/bin/sh",
        "-c",
        WITHOUT_THE_JOB_STREAMS,
        "menisk",
        ...programOfTheGuard(),
        "__guard",
        String(PROTOCOL),
        "--",
        ...command,
      ],
      {
        // Named: a folder lost since this process entered it must refuse the start, and Bun 1.4 lets an inherited one pass.
        cwd: folder,
        env,
        detached: true,
        // The fourth is a socket pair, whose other end the guard reads and writes as its fd 3.
        stdio: ["inherit", "inherit", "inherit", "pipe"],
      },
    );
  } catch (error) {
    throw new NoContainer(`its guard cannot start (${messageOf(error)})`);
  }
  // A guard that never ends must not keep this process alive: whoever waits for it does.
  guard.unref();
  const [, , , socket] = guard.stdio;
  if (typeof socket !== "number") {
    guard.kill("SIGKILL");
    throw new NoContainer("its guard has no channel to answer on");
  }
  const channel = new Channel(socket);
  const none = (why: string) => {
    channel.close();
    guard.kill("SIGKILL");
    return new NoContainer(why);
  };
  let born: string | undefined;
  try {
    born = reads.startOf(guard.pid);
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    // A container is its leader's number and start: a guard that cannot be named leads none.
    throw none(error.message);
  }
  // The two look the same from here, and neither says that this program was replaced.
  if (born === undefined) throw none("its guard ended at once, or the system does not tell of it");
  if ((await within(READY_WAIT, channel.next())) !== "ready") {
    throw none("its guard did not answer, this program was probably replaced");
  }
  const container: Container = { kind: "session", id: guard.pid, born };
  const report = reportOf(channel);

  // What the signals reach: the first one forwarded may end a shell, so what the job holds is noted just
  // before it, and the end that follows still names what the shell had started.
  const roster = new Roster();
  const running: Running = {
    exited: report.then(({ status }) => status),
    processorTime: () => report.processorTime(),
    said: () => report.said(),
    measure: () => memoryOfMembers(reads, container),
    // As without a wrapper: the group of the command, and no other. The end that follows reaches all.
    forward: (signal) => {
      try {
        insideOf(reads, container, roster);
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
      }
      signalTo(-container.id, signal);
    },
    stop: async (grace, say, record) => {
      const steps = sessionSteps(reads, container, signalTo, {
        roster,
        record,
        leader: leaderOnly,
        unlisted: unlistedOnce(say, "its own group and what was found before"),
      });
      return climb(steps, grace);
    },
    detach: () => channel.close(),
  };
  return {
    ...running,
    container,
    command: { pid: guard.pid, born },
    release: () => channel.tell("go\n"),
    abort: () => {
      channel.close();
      guard.kill("SIGKILL");
    },
  };
}

/**
 * What the guard said before its end of the socket closed: its status if it reported one, the processor time of the
 * command, and why a command did not start.
 */
function reportOf(channel: Channel) {
  let said: string | undefined;
  let processor: number | undefined;
  const done = (async (): Promise<{ status: PassedThrough | undefined }> => {
    for (let line = await channel.next(); line !== undefined; line = await channel.next()) {
      const failed = /^failed (.*)$/.exec(line)?.[1];
      if (failed !== undefined) said = failed;
      const used = /^processor (\d+)$/.exec(line)?.[1];
      if (used !== undefined) processor = Number(used);
      const status = /^status (\d+)$/.exec(line)?.[1];
      if (status !== undefined) return { status: PassedThrough.exited(Number(status)) };
    }
    return { status: undefined };
  })();
  return Object.assign(done, { said: () => said, processorTime: () => processor });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
