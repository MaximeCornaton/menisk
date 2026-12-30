/** What the tests that ask the hook about a command share: the deny rules of a person, and its answer. */
import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { thisProcess } from "../../src/adapters/processes.ts";
import { marked } from "../../src/domain/job-mark.ts";
import { isObject, parseJson } from "../../src/domain/json.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import type { Environment } from "../../src/domain/workers.ts";
import { bashCall, jsonAt, stringAt } from "../support.ts";
import { fromSources, type TestMachine } from "./machine.ts";

/** The variables a command of this `menisk run` is given, with the row it has in the queue, if it has one. */
export const markedBy = (run: ProcessIdentity, id: number | undefined): Environment =>
  marked({}, { run, id });

/** Inside a job that lives: the test process stands for its `menisk run`. */
export const INSIDE_A_JOB = markedBy(thisProcess(), 1);

/** Writes the deny rules of Claude Code that hold for a session in `folder`. */
export function deny(folder: string, ...patterns: string[]): void {
  mkdirSync(join(folder, ".claude"), { recursive: true });
  writeFileSync(
    join(folder, ".claude", "settings.json"),
    JSON.stringify({ permissions: { deny: patterns.map((pattern) => `Bash(${pattern})`) } }),
  );
}

/** The reason the hook refuses a command with, undefined when it lets it through. */
export async function told(
  machine: TestMachine,
  command: string,
  cwd = machine.repository,
  env: Environment = {},
): Promise<string | undefined> {
  const input = bashCall(cwd, command);
  const { output, errors, code } = await machine.result(
    machine.start([...fromSources(), "hook"], { input, env }),
  );
  expect([errors, code]).toEqual(["", 0]);
  if (output === "") return undefined;
  const answer = parseJson(output);
  if (!isObject(answer)) throw new Error("not an answer");
  return stringAt(jsonAt(answer, "hookSpecificOutput"), "permissionDecisionReason");
}
