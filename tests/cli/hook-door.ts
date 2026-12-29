/** What the tests that ask the hook about a command share: the deny rules of a person, and its answer. */
import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { bashCall, jsonAt, stringAt } from "../support.ts";
import { MAIN, type TestMachine } from "./machine.ts";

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
  env: Record<string, string> = {},
): Promise<string | undefined> {
  const input = bashCall(cwd, command);
  const { output, errors, code } = await machine.result(
    machine.start([process.execPath, MAIN, "hook"], { input, env }),
  );
  expect([errors, code]).toEqual(["", 0]);
  if (output === "") return undefined;
  const answer = parseJson(output);
  if (!isObject(answer)) throw new Error("not an answer");
  return stringAt(jsonAt(answer, "hookSpecificOutput"), "permissionDecisionReason");
}
