import { accessSync, constants, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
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
    const { code } = error;
    const [program = ""] = command;
    return {
      failure: startFailure({
        folder,
        folderState: folderStateOf(folder),
        program,
        missing: code === "ENOENT" && !isThere(program, folder, env),
        code,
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

/** A file that cannot start for another reason than its absence (its interpreter is not there) is still there. */
function isThere(program: string, folder: string, env: Environment): boolean {
  return program.includes("/")
    ? existsSync(resolve(folder, program))
    : Bun.which(program, { PATH: env.PATH ?? "", cwd: folder }) !== null;
}
