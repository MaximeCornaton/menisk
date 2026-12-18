import { closeSync, constants, openSync } from "node:fs";
import {
  type Contained,
  type Container,
  NoContainer,
  PROTOCOL,
  type Running,
} from "../../domain/container.ts";
import type { Environment } from "../../domain/workers.ts";
import { within } from "../within.ts";
import { Channel } from "./channel.ts";
import { endSession, groupsOf, membersOf, type SessionReads, signalGroups } from "./sessions.ts";

/** Milliseconds a guard has to say it is ready: a compiled one takes about 25 and a busy machine more. */
const READY_WAIT = 10_000;
const BYTES_PER_GB = 1024 ** 3;

export interface PosixReads extends SessionReads {
  memoryOf(pid: number): number;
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
    guard = Bun.spawn([...programOfTheGuard(), "__guard", String(PROTOCOL), "--", ...command], {
      env,
      detached: true,
      // The fourth is a socket pair, whose other end the guard reads and writes as its fd 3.
      stdio: ["inherit", "inherit", "inherit", "pipe"] as unknown as [
        "inherit",
        "inherit",
        "inherit",
      ],
    });
  } catch (error) {
    throw new NoContainer(`its guard cannot start (${messageOf(error)})`);
  }
  // A guard that never ends must not keep this process alive: whoever waits for it does.
  guard.unref();
  const channel = new Channel((guard as unknown as { stdio: number[] }).stdio[3] as number);
  const born = reads.startOf(guard.pid);
  if (born === undefined || (await within(READY_WAIT, channel.next())) !== "ready") {
    channel.close();
    guard.kill("SIGKILL");
    throw new NoContainer("its guard did not answer, this program was probably replaced");
  }
  const container: Container = { kind: "session", id: guard.pid, born };
  const ended = reportOf(channel);

  const running: Running = {
    exited: ended,
    measure: () =>
      membersOf(reads, container).reduce((sum, pid) => sum + reads.memoryOf(pid), 0) / BYTES_PER_GB,
    forward: (signal) => signalGroups(groupsOf(reads, container), signal),
    stop: (grace) => endSession(reads, container, grace),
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

/** The status the guard reported, or undefined when its end of the socket closed without one. */
async function reportOf(channel: Channel): Promise<number | undefined> {
  for (let line = await channel.next(); line !== undefined; line = await channel.next()) {
    const status = /^status (\d+)$/.exec(line)?.[1];
    if (status !== undefined) return Number(status);
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
