import { realpathSync } from "node:fs";

/** The path with its links followed, the path itself where the system does not follow them: it is not there, or goes round. */
export function realPathOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
