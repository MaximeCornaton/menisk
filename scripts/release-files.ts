import { isNewer, parseVersion } from "../src/domain/version.ts";

/** Reads a file of the repository by its path from the root. */
type Read = (file: string) => string;

/** A file that says the version of the program, and the one place where it does: the match is the version alone. */
interface VersionPlace {
  file: string;
  version: RegExp;
}

/** The place every other one follows. */
const PACKAGE: VersionPlace = { file: "package.json", version: /(?<=^ {2}"version": ")[^"]+/gm };

/** Every file that says the version. A page that shows it is added here, and nowhere else. */
const VERSION_PLACES: readonly VersionPlace[] = [
  PACKAGE,
  { file: "README.md", version: /(?<=^ {4}menisk )\S+(?= \(.*checksum verified\))/gm },
];

const CHANGELOG = "CHANGELOG.md";
/** The title of what the next release brings, which becomes its version. */
const UNRELEASED = /(?<=^## )Unreleased$/gm;

/** The one match of a pattern in a file: none, or two, is a file that is not written as expected. */
function theOne(text: string, pattern: RegExp, file: string): string {
  const found = text.match(pattern) ?? [];
  const [one] = found;
  if (one === undefined || found.length > 1)
    throw new Error(`${file}: expected one match of ${pattern}, found ${found.length}`);
  return one;
}

/** What each file says the version is. */
export const versionsSaid = (read: Read): Map<string, string> =>
  new Map(VERSION_PLACES.map(({ file, version }) => [file, theOne(read(file), version, file)]));

/** The files of the next release, as they are to be written. It throws before any is, so a refused release changes nothing. */
export function releasedFiles(read: Read, next: string): Map<string, string> {
  const current = theOne(read(PACKAGE.file), PACKAGE.version, PACKAGE.file);
  if (!parseVersion(next) || next.startsWith("v"))
    throw new Error(`${next} is not a version, such as 1.2.3`);
  if (!isNewer(next, current)) throw new Error(`${next} is not after ${current}`);
  const written = (file: string, pattern: RegExp, said: string): [string, string] => {
    const text = read(file);
    theOne(text, pattern, file);
    return [file, text.replace(pattern, said)];
  };
  return new Map([
    ...VERSION_PLACES.map(({ file, version }) => written(file, version, next)),
    written(CHANGELOG, UNRELEASED, `v${next}`),
  ]);
}
