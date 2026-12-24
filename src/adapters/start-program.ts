import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { type FolderState, type StartFailure, startFailure } from "../domain/start-failure.ts";
import type { Environment } from "../domain/workers.ts";
import { endsNowhere, isFileSystemError } from "./file-system-error.ts";

type Stdio = NonNullable<
  Bun.SpawnOptions.OptionsObject<
    Bun.SpawnOptions.Writable,
    Bun.SpawnOptions.Readable,
    Bun.SpawnOptions.Readable
  >["stdio"]
>;

/** Whether a command can still be started in this folder. */
export function canEnter(folder: string): boolean {
  return folderStateOf(folder) === "open";
}

/**
 * Starts the program of a command in its folder: the one start of a command, in a container or beside it. A start
 * that the system refuses is told as a `StartFailure`, never thrown; anything without a system code is a bug.
 */
export function startProgram(
  folder: string,
  command: readonly string[],
  env: Environment,
  stdio: Stdio,
): { child: Bun.Subprocess } | { failure: StartFailure } {
  try {
    return { child: Bun.spawn([...command], { cwd: folder, env, stdio }) };
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    const [program = ""] = command;
    const found = placeOf(program, folder, env);
    return {
      failure: startFailure({
        folder,
        folderState: folderStateOf(folder),
        program,
        missing: error.code === "ENOENT" && found === undefined,
        // The runtime looks for a program that may run, and says of any other that it is not there.
        code: (found && refusalOf(found)) ?? error.code,
      }),
    };
  }
}

function folderStateOf(folder: string): FolderState {
  try {
    if (!statSync(folder).isDirectory()) return "gone";
    accessSync(folder, constants.X_OK);
    return "open";
  } catch (error) {
    return endsNowhere(error) ? "gone" : "shut";
  }
}

/**
 * Where the name leads, that it can run or not: a program with no permission to run, or whose interpreter is not
 * there, is there. In the path only a file counts, as for a shell.
 */
function placeOf(program: string, folder: string, env: Environment): string | undefined {
  if (program.includes("/")) {
    const path = resolve(folder, program);
    return existsSync(path) ? path : undefined;
  }
  return (env.PATH ?? "")
    .split(delimiter)
    .map((entry) => resolve(folder, entry, program))
    .find((path) => isFile(path));
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The code with which the system refuses to run a file for its permissions; undefined when it does not. */
function refusalOf(path: string): string | undefined {
  try {
    accessSync(path, constants.X_OK);
    return undefined;
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    return error.code;
  }
}
