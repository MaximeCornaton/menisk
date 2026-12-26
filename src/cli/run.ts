import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { AGENTS } from "../adapters/agents/index.ts";
import { currentFolder } from "../adapters/folder.ts";
import { namedProcesses } from "../adapters/processes.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { system } from "../adapters/system.ts";
import { type JobRequest, runJob } from "../app/run-job.ts";
import { Exit, type RunEnding } from "../domain/exits.ts";
import type { Rule } from "../domain/rule.ts";
import { sessionOf } from "../domain/session.ts";
import { ENDING_SIGNALS } from "../domain/signals.ts";
import { minutes, positive, splitCommand } from "./arguments.ts";
import { endWith } from "./end-with.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineDigest } from "./machine-digest.ts";
import { machineRules } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { say } from "./messages.ts";
import { processActs, processConnections } from "./process-acts.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";
import { waitLine } from "./wait-line.ts";

export const RUN_HELP: HelpEntry = {
  name: "run",
  about:
    "Runs a command when the machine has room for it. Its input, output and exit code pass through. --fresh runs a check again even when it has passed on the same content.",
  options: "--cost GB  --timeout MIN  --priority  --allow-refused  --fresh  -- <command...>",
};

export async function run(args: string[]): Promise<RunEnding> {
  const { options, command } = splitCommand(args);
  const { values } = parseArgs({
    args: options,
    options: {
      cost: { type: "string" },
      timeout: { type: "string" },
      priority: { type: "boolean", default: false },
      "allow-refused": { type: "boolean", default: false },
      fresh: { type: "boolean", default: false },
    },
  });
  const request: JobRequest = {
    command,
    folder: currentFolder(),
    env: process.env,
    session: session(),
    priority: values.priority,
    allowRefused: values["allow-refused"],
    fresh: values.fresh,
    cost: values.cost === undefined ? undefined : positive("--cost", values.cost),
    timeout: values.timeout === undefined ? undefined : minutes("--timeout", values.timeout),
  };
  const { rules } = machineRules();
  const stopped = stopRequest();
  // What a signal ends with when an error left the run without an ending.
  let ending: RunEnding = "stopped";
  try {
    ending = await runInQueue(request, rules, stopped);
    return ending;
  } finally {
    // From here the place is given back, and only the messages can keep the process: as those of any program, they wait
    // for their reader, but not for long once a signal, whenever it came, asked for the end.
    void stopped.then(() => endSoon(Exit.run.exit(ending)));
  }
}

/** Milliseconds that a signal leaves the reader of a run to take its last messages, once the command has ended. */
const LAST_WORDS_WAIT = 2_000;

/** Ends the process then, if it has not ended by itself: the timer does not keep it. */
function endSoon(exit: Exit): void {
  setTimeout(() => endWith(exit), LAST_WORDS_WAIT).unref();
}

async function runInQueue(
  request: JobRequest,
  rules: readonly Rule[],
  stopped: Promise<NodeJS.Signals>,
): Promise<RunEnding> {
  const store = new QueueStore(meniskFile("queue.db"), processConnections);
  try {
    const units = {
      minutes: (n: number) => forAgent([v.minutes(n)]),
      size: (gb: number) => forAgent([v.size(gb)]),
    };
    return await runJob(request, {
      rules,
      digest: machineDigest(),
      store,
      acts: await processActs("runPoll"),
      stopped,
      say,
      // The home folder is there before Menisk is, and can be locked though nothing can be written in it.
      placeBeside: system.placeBeside(homedir()),
      describe: waitLine,
      units,
    });
  } finally {
    store.close();
  }
}

/** An agent that gives its pid to its commands keeps it for a detached command; else the nearest agent above. */
function session(): number {
  for (const { pidVariable } of AGENTS) {
    const given = Number(pidVariable && process.env[pidVariable]);
    if (given > 0) return given;
  }
  return sessionOf(namedProcesses(), process.ppid, (path) =>
    AGENTS.some((agent) => agent.processes.test(path)),
  );
}

/** Settles with the signal that asked this process to stop: its command is given it before being stopped. */
function stopRequest(): Promise<NodeJS.Signals> {
  return new Promise((resolve) => {
    for (const signal of ENDING_SIGNALS) {
      process.on(signal, () => resolve(signal));
    }
  });
}
