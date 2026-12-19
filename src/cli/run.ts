import { parseArgs } from "node:util";
import { QueueStore } from "../adapters/queue-store.ts";
import { runJob } from "../app/run-job.ts";
import { agentOfThisCommand } from "./agent-above.ts";
import { minutes, positive, splitCommand } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineRules } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";
import { waitLine } from "./wait-line.ts";

export const RUN_HELP: HelpEntry = {
  name: "run",
  about:
    "Runs a command when the machine has room for it. Its input, output and exit code pass through. --fresh runs a check again even when it has passed on the same content.",
  options: "--cost GB  --timeout MIN  --priority  --allow-refused  --fresh  -- <command...>",
};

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
    const say = (text: string) => console.error(`menisk: ${forAgent(text)}`);
    const limit = (n: number) => forAgent([v.minutes(n)]);
    return await runJob(request, {
      rules,
      store,
      stopped,
      say,
      describe: waitLine,
      minutes: limit,
    });
  } finally {
    store.close();
  }
}

/** The agent the command runs under, which a detached command keeps; else the parent. */
const session = (): number => agentOfThisCommand() ?? process.ppid;

/** Settles with the signal that asked this process to stop: its command is given it before being stopped. */
function stopRequest(): Promise<NodeJS.Signals> {
  return new Promise((resolve) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.on(signal, () => resolve(signal));
    }
  });
}
