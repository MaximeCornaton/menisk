import { fstatSync } from "node:fs";
import { type Container, GUARD_GRACE, PROTOCOL } from "../../domain/container.ts";
import { Exit, type GuardEnding, PassedThrough } from "../../domain/exits.ts";
import { ENDING_SIGNALS } from "../../domain/signals.ts";
import { NO_RECORD } from "../../domain/stop-record.ts";
import { currentFolder } from "../folder.ts";
import { processorTimeOf, startProgram } from "../start-program.ts";
import { climb, signalTo } from "../stop.ts";
import { Channel } from "./channel.ts";
import { leaderOnly, type SessionReads, sessionSteps } from "./sessions.ts";

/** The descriptor of the socket its wrapper gives it (`stdio[3]` of `Bun.spawn`). */
const CHANNEL = 3;
/**
 * Where the wrapper hands the output and the errors of the job: the guard's own are /dev/null until the
 * protocol is proven, so that a program that is not a guard (an older menisk, which prints its help) never
 * writes on the job's output. Its input is the job's, which it never reads.
 */
const JOB_OUTPUT = 4;
const JOB_ERRORS = 5;

/**
 * The process that leads the session of a job, behind `menisk run`. It reads one socket, starts one command
 * when told to, and reports its status. It has no access to the queue.
 *
 * - What the command used of the processor is said as `processor <ms>` before its status, when it is known.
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
): Promise<GuardEnding> {
  if (protocol !== PROTOCOL) return "otherProtocol";
  for (const signal of ENDING_SIGNALS) process.on(signal, () => {});
  // Read before `ready`, since a guard that cannot tell them must start nothing: the folder of the job, where its
  // command starts, and its own start, which names the session it would stop.
  const folder = currentFolder();
  const born = reads.startOf(process.pid);
  if (born === undefined) return "noGuard";
  const channel = new Channel(CHANNEL);
  channel.tell("ready\n");
  if ((await channel.next()) !== "go") return "notAsked";
  // The one place a status goes on the socket: the number of an ending is told by its converter.
  const report = (ending: GuardEnding): GuardEnding => {
    channel.tell(`status ${Exit.guard.exit(ending).status}\n`);
    return ending;
  };

  const start = startProgram(folder, command, process.env, [
    "inherit",
    given(JOB_OUTPUT),
    given(JOB_ERRORS),
  ]);
  if ("failure" in start) {
    // Said to the wrapper, which prints it as every line an agent reads: this process writes none.
    channel.tell(`failed ${start.failure.said}\n`);
    return report(start.failure.ending);
  }
  const started = start.child;
  const wrapperGone = (async () => {
    while ((await channel.next()) !== undefined);
  })();

  const ended = started.exited.then(PassedThrough.exited);
  const status = await Promise.race([ended, wrapperGone]);
  if (status === undefined) {
    const own: Container = { kind: "session", id: process.pid, born };
    try {
      const steps = sessionSteps(reads, own, signalTo, {
        own: process.pid,
        record: NO_RECORD,
        leader: leaderOnly,
      });
      await climb(steps, GUARD_GRACE);
    } catch {
      // A stop that fails must not leave the job: the force below needs nothing to be read.
    }
    // What is left of its own group, the guard included.
    signalTo(-process.pid, "SIGKILL");
    return "wrapperGone";
  }
  const processor = processorTimeOf(started);
  if (processor !== undefined) channel.tell(`processor ${processor}\n`);
  return report(status);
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
