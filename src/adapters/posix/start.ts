import { closeSync, constants, openSync } from "node:fs";
import {
  type Contained,
  type Container,
  NoContainer,
  PROTOCOL,
  type Running,
  sessionLedBy,
} from "../../domain/container.ts";
import { PassedThrough } from "../../domain/exits.ts";
import { BYTES_PER_GB } from "../../domain/machine.ts";
import { Roster } from "../../domain/processes.ts";
import type { Environment } from "../../domain/workers.ts";
import { NoAnswer } from "../no-answer.ts";
import { cannotList, climb, signalTo } from "../stop.ts";
import { within } from "../within.ts";
import { Channel } from "./channel.ts";
import {
  leaderOnly,
  lookAt,
  membersOf,
  type SessionReads,
  sessionSteps,
  signalGroups,
} from "./sessions.ts";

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
  memoryOf(pid: number): number;
}

/** GB that the members of a job need, the guard apart. */
export function memoryOfMembers(reads: PosixReads, container: Container): number {
  return (
    membersOf(reads, container).reduce((sum, pid) => sum + reads.memoryOf(pid), 0) / BYTES_PER_GB
  );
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
  const born = reads.startOf(guard.pid);
  if (born === undefined || (await within(READY_WAIT, channel.next())) !== "ready") {
    channel.close();
    guard.kill("SIGKILL");
    throw new NoContainer("its guard did not answer, this program was probably replaced");
  }
  const container = sessionLedBy({ pid: guard.pid, born });
  const report = reportOf(channel);

  // What the signals reach: the first one forwarded may end a shell, so what the job holds is noted just
  // before it, and the end that follows still names what the shell had started.
  const roster = new Roster();
  const running: Running = {
    exited: report.then(({ status }) => status),
    said: () => report.said(),
    measure: () => memoryOfMembers(reads, container),
    // As without a wrapper: the group of the command, and no other. The end that follows reaches all.
    forward: (signal) => {
      try {
        lookAt(reads, container, roster);
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
      }
      signalGroups(signalTo, [container.id], signal);
    },
    stop: (grace, say) => {
      let said = false;
      // When the processes cannot be listed, the leader of the command's group is all there is to look at: the
      // same stop goes on with it, so nothing is asked twice and the grace is not given twice.
      const unlisted = (error: NoAnswer) => {
        if (!said) say(cannotList(error, "its own group"));
        said = true;
        return leaderOnly(container);
      };
      return climb(sessionSteps(reads, container, signalTo, { roster, unlisted }), grace);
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

/** What the guard said before its end of the socket closed: its status if it reported one, and why a command did not start. */
function reportOf(channel: Channel) {
  let said: string | undefined;
  const done = (async (): Promise<{ status: PassedThrough | undefined }> => {
    for (let line = await channel.next(); line !== undefined; line = await channel.next()) {
      const failed = /^failed (.*)$/.exec(line)?.[1];
      if (failed !== undefined) said = failed;
      const status = /^status (\d+)$/.exec(line)?.[1];
      if (status !== undefined) return { status: PassedThrough.exited(Number(status)) };
    }
    return { status: undefined };
  })();
  return Object.assign(done, { said: () => said });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
