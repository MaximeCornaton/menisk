import { clock } from "../adapters/clock.ts";
import { readCeiling, readPressure } from "../adapters/machine.ts";
import { unlessNeverTold } from "../adapters/no-answer.ts";
import { enterContainers, keepAwake, leaveCrashHandler } from "../adapters/processes.ts";
import type { RunEnding } from "../domain/exits.ts";
import { memoryWatch } from "../domain/memory-watch.ts";
import { NOT_COMPARED } from "../domain/pass.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { NO_RECORD } from "../domain/stop-record.ts";
import { type EndStore, endRun, remembered } from "./end-run.ts";
import { judgedCommand } from "./known-command.ts";
import { leaveQueue } from "./leave-queue.ts";
import { lineOf } from "./line-of.ts";
import { pausesUntil } from "./next-poll.ts";
import { exitOf, type Telling } from "./run-ending.ts";
import { follow, startOf } from "./start-command.ts";
import { stopRecordOf } from "./stop-record.ts";
import { type TurnPorts, type TurnRequest, takeTurn } from "./take-turn.ts";

export interface JobRequest extends TurnRequest {
  command: readonly string[];
  allowRefused: boolean;
  /** Minutes, in place of the limit of its rule. */
  timeout: number | undefined;
}

/** What a run is given. */
interface RunPorts extends TurnPorts, Telling {
  rules: readonly Rule[];
  /** One queue for every step: the turn, the start, the stop record, leaving the queue and the end. */
  store: TurnPorts["store"] & EndStore;
}

/** Runs a command when the machine has room for it, and gives how it ended. */
export async function runJob(request: JobRequest, ports: RunPorts): Promise<RunEnding> {
  const { command } = request;
  const { stopped, say } = ports;
  // Before anything is started, `judgedCommand` included: some systems must join the job's container first.
  enterContainers();
  // Before anything too: what is started after inherits it.
  leaveCrashHandler();
  const normal = lineOf(command);
  const judged = await judgedCommand(normal, request.folder, ports.rules);
  const { rule } = judged;
  if (isRefused(rule, request.allowRefused)) {
    say(`refused, ${rule.why}`);
    return "forThePerson";
  }
  // A first reading of the clock says whether the awake clock answers. Said once for this run: a clock that cannot be
  // read is kept so for the life of the process, which cannot know whether another run said it. The times and the
  // sweeps then count the sleep, as before. The limit of this run falls back to the timer of the process, which counts
  // the sleep on Linux and not on macOS, so the line does not claim it.
  clock.now();
  if (clock.unread)
    say(`${clock.unread}, so the times and the sweeps count the sleep of the machine`);
  // Held from here to the end of this process: its arrival, its wait, its run, and its last messages until they are read.
  keepAwake(process.pid);
  const limit = request.timeout ?? rule.timeout;
  const taken = await takeTurn(request, ports, normal, judged, limit);
  const { turn, shown } = taken;
  // Whenever the stop was asked, nothing is started after it. A place just taken leaves with this process.
  if (turn.outcome === "stopped" || (await pausesUntil(stopped).now())) return "stopped";
  if (turn.outcome === "passed") {
    say(
      `already passed on this content (${turn.content.name}), not run again; ${NOT_COMPARED} (--fresh runs it)`,
    );
    return "passed";
  }
  if (turn.outcome === "beside") say(`${turn.reason}, so the command runs beside the queue`);

  const placed =
    taken.outcome === "queued" && turn.outcome === "started"
      ? { id: turn.id, startedAt: turn.started.wall, job: taken.job }
      : undefined;
  const takesPlace = turn.outcome !== "inside";
  const start = startOf(
    normal,
    request,
    { limits: turn.limits, takesPlace, run: taken.run },
    placed,
  );
  // What a runaway is judged by is read here, when the watch is made, before the command starts.
  const watch = memoryWatch({
    ceiling: readCeiling,
    pressure: () => unlessNeverTold(readPressure),
  });
  const followed = follow(start, placed, ports, {
    limit,
    stopped,
    say,
    watch,
    record: placed ? stopRecordOf(ports.store, ports.acts, placed.job) : NO_RECORD,
  });
  const leaving =
    turn.outcome === "beside" && turn.queuedAs !== undefined
      ? leaveQueue(ports, turn.queuedAs, followed)
      : undefined;
  const result = await followed;
  if (result === undefined) return "catchAll";
  const ended = clock.now();
  await leaving;
  if (taken.outcome === "queued") {
    const { task, readContent, job } = taken;
    await endRun(ports, {
      run: placed?.job,
      task,
      result,
      // What the turn is about: the files it arrived with, or that it read again before a pass answered.
      content: taken.turn.content,
      readContent,
      history: turn.outcome === "started" ? remembered(job, turn, result, ended) : undefined,
    });
  }
  return exitOf(result, ports, limit, shown, placed !== undefined);
}
