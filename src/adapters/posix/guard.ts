import { type Container, GUARD_GRACE, PROTOCOL } from "../../domain/container.ts";
import { Channel } from "./channel.ts";
import { endSession, type SessionReads } from "./sessions.ts";

/** The descriptor of the socket its wrapper gives it (`stdio[3]` of `Bun.spawn`). */
const CHANNEL = 3;
/** What a shell says of a command it cannot start, and what this process says of a protocol it does not speak. */
const NOT_FOUND = 127;
const OTHER_PROTOCOL = 2;
const WRAPPER_GONE = 143;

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
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => {});
  const channel = new Channel(CHANNEL);
  channel.tell("ready\n");
  if ((await channel.next()) !== "go") return 0;

  let started: Bun.Subprocess;
  try {
    started = Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"] });
  } catch (error) {
    console.error(`menisk: ${error instanceof Error ? error.message : error}`);
    channel.tell(`status ${NOT_FOUND}\n`);
    return NOT_FOUND;
  }
  const born = reads.startOf(process.pid);
  const wrapperGone = (async () => {
    while ((await channel.next()) !== undefined);
  })();

  const status = await Promise.race([started.exited, wrapperGone]);
  if (status === undefined) {
    const own: Container = { kind: "session", id: process.pid, born: born ?? "" };
    await endSession(reads, own, GUARD_GRACE, process.pid);
    return WRAPPER_GONE;
  }
  channel.tell(`status ${status}\n`);
  return status;
}
