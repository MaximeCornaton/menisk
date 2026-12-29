import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { minorsAfterThisOne } from "../support.ts";
import type { TestMachine } from "./machine.ts";
import { MAIN } from "./machine.ts";

/** The way each command that never makes the queue is asked, the command first: `person` runs it at a terminal. */
export const READERS: Record<string, { args: string[]; input?: string; person?: true }> = {
  status: { args: ["status"] },
  "status at a terminal": { args: ["status"], person: true },
  "status --json": { args: ["status", "--json"] },
  "status --live without a terminal": { args: ["status", "--live"] },
  mode: { args: ["mode"] },
  "mode at a terminal": { args: ["mode"], person: true },
  history: { args: ["history"] },
  "history --json": { args: ["history", "--json"] },
  explain: { args: ["explain", "--", "true"] },
  tokens: { args: ["tokens"] },
  hook: {
    args: ["hook"],
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "npx tsc" } }),
  },
  "--version": { args: ["--version"] },
  help: { args: ["help"] },
  "--help": { args: ["--help"] },
  "-h": { args: ["-h"] },
};

/** One way of asking, started on `machine` with the variables of `env` set over those of a test. */
export function ask(
  machine: TestMachine,
  { args, input, person }: (typeof READERS)[string],
  env: Record<string, string>,
) {
  if (person) return machine.inTerminalWith(env, ...args);
  return machine.start([MAIN, ...args], { env, ...(input === undefined ? {} : { input }) });
}

/**
 * The update check on, asking a folder of `machine` that says a newer version is out, never the network: the
 * variables to start a command with.
 */
export function updateCheckOn(machine: TestMachine): Record<string, string> {
  const release = join(machine.home, "release");
  mkdirSync(release);
  writeFileSync(join(release, "VERSION"), `${minorsAfterThisOne(1)}\n`);
  return { MENISK_NO_UPDATE_CHECK: "", MENISK_BASE_URL: `file://${release}` };
}
