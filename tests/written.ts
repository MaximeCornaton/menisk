import { existsSync, readFileSync } from "node:fs";

/**
 * The lines a program that still runs has written in a file: none before the file exists, nor while it is empty, which
 * it is between the moment a shell opens it and the moment it writes. A line counts once it has ended.
 */
export function writtenLines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").slice(0, -1) : [];
}
