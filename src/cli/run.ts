import { parseArgs } from "node:util";
import { EVERY_AGENT } from "../adapters/agents/index.ts";
import { namedProcesses } from "../adapters/processes.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { runJob } from "../app/run-job.ts";
import { type NamedProcess, sessionOf } from "../domain/session.ts";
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
    session: session(process.env, namedProcesses, process.ppid),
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

/**
 * An agent that gives its pid to its commands keeps it for a detached command; else the nearest agent above.
 * Every agent counts, whether it has a hook on this system or not: a session without a hook is still a session.
 */
export function session(
  env: NodeJS.ProcessEnv,
  processes: () => readonly NamedProcess[],
  parent: number,
): number {
  for (const { pidVariable } of EVERY_AGENT) {
    const given = Number(pidVariable && env[pidVariable]);
    if (given > 0) return given;
  }
  return sessionOf(processes(), parent, (path) =>
    EVERY_AGENT.some((agent) => agent.processes.test(path)),
  );
}

function stopRequest(): Promise<void> {
  return new Promise((resolve) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => resolve());
  });
}
