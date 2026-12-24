import { isNewer, plainVersion } from "../src/domain/version.ts";
import { CHANGELOG, releasedAs } from "./changelog.ts";
import { Refusal } from "./refusal.ts";

/** Reads a file of the repository by its path from the root. */
type Read = (file: string) => string;

/** The one place of a file that shows the version. */
class VersionPlace {
  readonly file: string;
  /** It matches the version alone, wherever it is shown: twice is a file that is not written as expected. */
  readonly #shown: RegExp;

  constructor(file: string, shown: RegExp) {
    this.file = file;
    this.#shown = shown;
  }

  /** The version it shows. It throws when the file shows none, or more than one. */
  shown(read: Read): string {
    return this.#in(read(this.file));
  }

  /** The file, with another version in that place and nothing else changed. */
  showing(read: Read, version: string): string {
    const text = read(this.file);
    this.#in(text);
    return text.replace(this.#shown, version);
  }

  #in(text: string): string {
    const found = text.match(this.#shown) ?? [];
    const [one] = found;
    if (one === undefined || found.length > 1)
      throw new Refusal(`${this.file} shows the version ${found.length} times, not once`);
    return one;
  }
}

/** The home of the version, which every other place follows. */
const HOME = new VersionPlace("package.json", /(?<=^ {2}"version": ")[^"]+/gm);

/** Every place a release writes. Any other page writes `<version>`, which never grows old. */
const PLACES: readonly VersionPlace[] = [
  HOME,
  new VersionPlace("README.md", /(?<=^ {4}menisk )\S+(?= \(.*checksum verified\))/gm),
];

/** The version each file shows. */
export const versionsShown = (read: Read): Map<string, string> =>
  new Map(PLACES.map((place) => [place.file, place.shown(read)]));

/** The files of the next release, as they are to be written. It throws before it gives any, so a refusal changes nothing. */
export function releasedFiles(read: Read, next: string): Map<string, string> {
  if (plainVersion(next) !== next) throw new Refusal(`"${next}" is not a version, such as 1.2.3`);
  const current = HOME.shown(read);
  if (!isNewer(next, current)) throw new Refusal(`${next} is not after ${current}`);
  return new Map([
    ...PLACES.map((place): [string, string] => [place.file, place.showing(read, next)]),
    [CHANGELOG, releasedAs(next, read(CHANGELOG))],
  ]);
}
