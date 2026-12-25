import { isNewer, plainVersion } from "../src/domain/version.ts";
import { CHANGELOG, releasedAs } from "./changelog.ts";
import { Refusal } from "./refusal.ts";

/** Reads a file of the repository by its path from the root. */
type Read = (file: string) => string;

/**
 * The home of the version, the one place a release writes it: every other page writes `<version>`, which never grows
 * old. It matches the version alone, wherever it is shown.
 */
const HOME = "package.json";
const SHOWN = /(?<=^ {2}"version": ")[^"]+/gm;

/** The version the home shows. It throws when it shows none, or more than one. */
export function versionShown(read: Read): string {
  const found = read(HOME).match(SHOWN) ?? [];
  const [one] = found;
  if (one === undefined || found.length > 1)
    throw new Refusal(`${HOME} shows the version ${found.length} times, not once`);
  return one;
}

/** The files of the next release, as they are to be written. It throws before it gives any, so a refusal changes nothing. */
export function releasedFiles(read: Read, next: string): Map<string, string> {
  if (plainVersion(next) !== next) throw new Refusal(`"${next}" is not a version, such as 1.2.3`);
  const current = versionShown(read);
  if (!isNewer(next, current)) throw new Refusal(`${next} is not after ${current}`);
  return new Map([
    [HOME, read(HOME).replace(SHOWN, next)],
    [CHANGELOG, releasedAs(next, read(CHANGELOG))],
  ]);
}
