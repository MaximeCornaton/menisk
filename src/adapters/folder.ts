import { accessSync, constants, statSync } from "node:fs";
import { type FolderState, folderFailure, type StartFailure } from "../domain/start-failure.ts";
import { endsNowhere, isFileSystemError } from "./file-system-error.ts";

/** The folder Menisk stands in is gone or shut: the message says it, and the ending is that of a start in it. */
export class LostFolder extends Error {
  readonly ending: StartFailure["ending"];

  constructor({ said, ending }: StartFailure) {
    super(said);
    this.ending = ending;
  }
}

/** The one reading of the folder this process stands in: the runtime starts a script even in a lost one. */
export function currentFolder(): string {
  try {
    return process.cwd();
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw new LostFolder(folderFailure(lostAs(error)));
  }
}

/** The same, undefined when the folder is lost: for what can do without it. */
export function folderIfThere(): string | undefined {
  try {
    return currentFolder();
  } catch (error) {
    if (error instanceof LostFolder) return undefined;
    throw error;
  }
}

export function folderStateOf(folder: string): FolderState {
  try {
    if (!statSync(folder).isDirectory()) return "gone";
    accessSync(folder, constants.X_OK);
    return "open";
  } catch (error) {
    return lostAs(error);
  }
}

/** Whether a command can still be started in this folder. */
export function canEnter(folder: string): boolean {
  return folderStateOf(folder) === "open";
}

/** How a folder is lost, told by the refusal of the system. */
function lostAs(error: unknown): Exclude<FolderState, "open"> {
  return endsNowhere(error) ? "gone" : "shut";
}
