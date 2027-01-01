import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { type StartFailure, startFailure } from "../domain/start-failure.ts";
import { MICROSECONDS_PER_MILLISECOND } from "../domain/units.ts";
import type { Environment } from "../domain/workers.ts";
import { isFileSystemError } from "./file-system-error.ts";
import { folderStateOf } from "./folder.ts";

type Stdio = NonNullable<
  Bun.SpawnOptions.OptionsObject<
    Bun.SpawnOptions.Writable,
    Bun.SpawnOptions.Readable,
    Bun.SpawnOptions.Readable
  >["stdio"]
>;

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
    // As the runtime looks: an empty entry of the path is none.
    const found = programAt(program, folder, pathEntries(env.PATH ?? "").filter(Boolean));
    return {
      failure: startFailure({
        folder,
        folderState: folderStateOf(folder),
        command,
        missing: error.code === "ENOENT" && found === undefined,
        // The runtime looks for a program that may run, and says of any other that it is not there.
        code: (found && refusalOf(found)) ?? error.code,
      }),
    };
  }
}

/** What `processorTimeOf` reads of a program: the figure of the runtime, in microseconds. */
interface Measured {
  resourceUsage(): { cpuTime: { total: bigint } } | undefined;
}

/**
 * Milliseconds of processor a program that ended used, with the descendants it waited for (the `wait4` of the
 * runtime); undefined while it runs, or when the runtime does not tell.
 */
export function processorTimeOf(child: Measured): number | undefined {
  const used = child.resourceUsage()?.cpuTime.total;
  return used === undefined ? undefined : Number(used / MICROSECONDS_PER_MILLISECOND);
}

/** The path the system searches for a command that has none. */
export const SYSTEM_PATH = "/usr/bin:/bin";

/**
 * Whether a program that starts another as the system does (`nice`) finds one it may run: an empty entry of the path
 * is then the folder of the command.
 */
export function findsProgramToRun(program: string, folder: string, env: Environment): boolean {
  const found = programAt(program, folder, pathEntries(env.PATH ?? SYSTEM_PATH));
  // A folder of that name is there, and is no program.
  return found !== undefined && isFile(found) && refusalOf(found) === undefined;
}

const pathEntries = (path: string) => path.split(delimiter);

/**
 * Where the name of a program leads, that it can run or not: one with no permission to run, or whose interpreter is
 * not there, is there. In the entries of the path: only files count, and the first that may run comes before one
 * that may not.
 */
function programAt(
  program: string,
  folder: string,
  entries: readonly string[],
): string | undefined {
  if (program.includes("/")) {
    const path = resolve(folder, program);
    return existsSync(path) ? path : undefined;
  }
  // The path is read no further than the first that may run: this is asked before every command.
  let shut: string | undefined;
  for (const entry of entries) {
    const file = resolve(folder, entry, program);
    if (!isFile(file)) continue;
    if (refusalOf(file) === undefined) return file;
    shut ??= file;
  }
  return shut;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether this very path is a file that may be run. */
export const runnable = (path: string): boolean => isFile(path) && refusalOf(path) === undefined;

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
