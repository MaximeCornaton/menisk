/**
 * How the files are read that tell the rules of a person, a link followed: a pipe would block its reader, a huge file
 * would hold it.
 */
import { readFileSync, statSync } from "node:fs";
import { readIfThere } from "./file-system-error.ts";

/** Such a file is rarely past some kilobytes: a larger one than this is not read. */
const MOST_BYTES = 4 * 1024 * 1024;

/** The text of a plain file, undefined when nothing is there; what is there and cannot be read so is thrown. */
export function smallFileIfThere(path: string): string | undefined {
  return readIfThere(path, (file) => {
    const info = statSync(file);
    if (!info.isFile() || info.size > MOST_BYTES)
      throw new Error(`not a small plain file: ${file}`);
    return readFileSync(file, "utf8");
  });
}
