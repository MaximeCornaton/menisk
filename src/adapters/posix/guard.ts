import { fstatSync } from "node:fs";
import { type Container, GUARD_GRACE, PROTOCOL } from "../../domain/container.ts";
import { ENDING_SIGNALS, exitCodeOf } from "../../domain/signals.ts";
import { climb, signalTo } from "../stop.ts";
import { Channel } from "./channel.ts";
import { type SessionReads, sessionSteps } from "./sessions.ts";

/** The descriptor of the socket its wrapper gives it (`stdio[3]` of `Bun.spawn`). */
const CHANNEL = 3;
/**
 * Where the wrapper hands the output and the errors of the job: the guard's own are /dev/null until the
 * protocol is proven, so that a program that is not a guard (an older menisk, which prints its help) never
 * writes on the job's output. Its input is the job's, which it never reads.
 */
export const JOB_OUTPUT = 4;
export const JOB_ERRORS = 5;
/** What a shell says of a command it cannot start, and what this process says of a protocol it does not speak. */
const NOT_FOUND = 127;
const OTHER_PROTOCOL = 2;
const WRAPPER_GONE = exitCodeOf("SIGTERM");

/**
 * The process that leads the session of a job, behind `menisk run`. It reads one socket, starts one command
 * when told to, and reports its status. It has no access to the queue.
 *
 * - The wrapper writes `go`. The guard answers `ready` first, so a wrapper knows its guard speaks its protocol.
 * - The command's status is said once, as `status <n>`, and is the guard's own exit status: what `Bun.spawn`
 *   says of the command, as it would have said it to the wrapper itself. Nothing is sent to itself: a signal
 *   that this process gave would end it in other ways than the command did.
 * - The end of the socket before that report means the wrapper died: the command, and everything in the
 *   session, gets SIGTERM, then SIGKILL after `GUARD_GRACE`. Only a report proves that a command ended.
 * - INT, TERM and HUP given to the group of the session reach the command; the guard lives on to report.
 */
export async function guard(
  reads: SessionReads,
  protocol: number,
  command: readonly string[],
): Promise<number> {
  if (protocol !== PROTOCOL) return OTHER_PROTOCOL;
  for (const signal of ENDING_SIGNALS) process.on(signal, () => {});
  const channel = new Channel(CHANNEL);
  channel.tell("ready\n");
  if ((await channel.next()) !== "go") return 0;

  let started: Bun.Subprocess;
  try {
    started = Bun.spawn([...command], {
      stdio: ["inherit", given(JOB_OUTPUT), given(JOB_ERRORS)] as ["inherit", "ignore", "ignore"],
    });
  } catch (error) {
    // Said to the wrapper, which prints it as every line an agent reads: this process writes none.
    const why = (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ");
    channel.tell(`failed ${why}\nstatus ${NOT_FOUND}\n`);
    return NOT_FOUND;
  }
  const born = reads.startOf(process.pid);
  const wrapperGone = (async () => {
    while ((await channel.next()) !== undefined);
  })();

  const status = await Promise.race([started.exited, wrapperGone]);
  if (status === undefined) {
    const own: Container = { kind: "session", id: process.pid, born: born ?? "" };
    try {
      await climb(sessionSteps(reads, own, signalTo, { own: process.pid }), GUARD_GRACE);
    } catch {
      // The processes cannot be read: the whole group is what is left to end.
      signalTo(-process.pid, "SIGKILL");
    }
    return WRAPPER_GONE;
  }
  channel.tell(`status ${status}\n`);
  return status;
}

/** A descriptor of the job when the wrapper gave one (it had none open otherwise), nothing if not. */
function given(fd: number): number | "ignore" {
  try {
    fstatSync(fd);
    return fd;
  } catch {
    return "ignore";
  }
}
