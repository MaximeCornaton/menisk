import { parseArgs } from "node:util";
import { namedProcesses } from "../adapters/processes.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { runJob } from "../app/run-job.ts";
import { sessionOf } from "../domain/session.ts";
import { minutes, positive, splitCommand } from "./arguments.ts";
import { machineRules } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";

export const RUN_HELP = `menisk run [--cost GB] [--timeout MIN] [--priority] [--allow-refused] [--fresh]
           -- <command...>
  Runs a command when the machine has room for it. Its input, output and exit code pass through.
  --fresh runs a check again even when it has passed on the same content.`;

export async function run(args: string[]): Promise<number> {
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
  const request = {
    command,
    folder: process.cwd(),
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
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const say = (text: string) => console.error(`menisk: ${text}`);
    return await runJob(request, { rules, store, stopped, say });
  } finally {
    store.close();
  }
}

/** Claude Code gives its pid to its commands, and a detached command keeps it. */
function session(): number {
  const given = Number(process.env.CLAUDE_PID);
  return given > 0 ? given : sessionOf(namedProcesses(), process.ppid);
}

function stopRequest(): Promise<void> {
  return new Promise((resolve) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => resolve());
  });
}
