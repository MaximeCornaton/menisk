import type { RunEnding } from "./exits.ts";
import { shownProgram } from "./redaction.ts";
import { givenBy } from "./words.ts";

/** Whether the folder of a command can still be entered. */
export type FolderState = "open" | "gone" | "shut";

/** What is known when a program could not be started. */
export interface FailedStart {
  folder: string;
  folderState: FolderState;
  /** What was to be started, as it was asked: its first word names the program. */
  command: readonly string[];
  /** No file has that name, in its folder or in the path. */
  missing: boolean;
  /** The code of the system for the failed start, `ENOENT` for one. */
  code: string;
}

/** A command that could not be started: how it ends, and the line that says why. */
export interface StartFailure {
  ending: Extract<RunEnding, "catchAll" | "notExecutable" | "notFound">;
  said: string;
}

/**
 * The one home of why a command cannot be started, of the sentence that says it and of the code it ends with: the
 * one a shell gives (1 for a folder, as its `cd` does). The folder is asked first: in a folder that cannot be
 * entered, the system blames the program.
 */
export function startFailure({
  folder,
  folderState,
  command,
  missing,
  code,
}: FailedStart): StartFailure {
  if (folderState !== "open") return folderFailure(folderState, folder);
  if (missing) return notStarted("notFound", missingSaid(command));
  return notStarted("notExecutable", `${shownProgram(command)} cannot be run (${code})`);
}

/** A variable typed where the program goes is named, never its value: nothing of the shell reads it there. */
function missingSaid(command: readonly string[]): string {
  const variable = givenBy(command[0] ?? "");
  if (variable === undefined) return `${shownProgram(command)} is not found`;
  return `${variable} is a variable, not a program: put it before menisk, or after env`;
}

/** The folder Menisk stands in, once it is lost: the system no longer says its name. */
const UNNAMED = "it was called from";

/** A folder that cannot be entered, so nothing is started in it. */
export function folderFailure(
  folderState: Exclude<FolderState, "open">,
  folder = UNNAMED,
): StartFailure {
  const state = folderState === "gone" ? "is gone" : "cannot be entered";
  return notStarted("catchAll", `the folder ${folder} ${state}`);
}

/** One line, whatever the names hold: the guard sends it as one line of its protocol. */
function notStarted(ending: StartFailure["ending"], why: string): StartFailure {
  return { ending, said: `the command was not started: ${why.replaceAll(/[\r\n]+/g, " ")}` };
}
