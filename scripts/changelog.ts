import { Refusal } from "./refusal.ts";

/** The file, from the root of the repository. */
export const CHANGELOG = "CHANGELOG.md";

const TITLE_MARK = "## ";
const titleLine = (title: string) => `${TITLE_MARK}${title}`;
/** What the next release brings, until the release gives it its version. */
const UNRELEASED = "Unreleased";

/** The notes of each section, by title, in the order of the file. A title is there once. */
export function sectionsOf(changelog: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let notes: string[] | undefined;
  for (const line of changelog.split("\n")) {
    if (!line.startsWith(TITLE_MARK)) {
      notes?.push(line);
      continue;
    }
    const title = line.slice(TITLE_MARK.length);
    if (sections.has(title)) throw new Refusal(`${CHANGELOG} has two sections "${line}"`);
    notes = [];
    sections.set(title, notes);
  }
  return new Map([...sections].map(([title, lines]) => [title, lines.join("\n").trim()]));
}

/** The notes under a title. It throws when there are none: a release says what it brings. */
export function notesOf(title: string, changelog: string): string {
  const notes = sectionsOf(changelog).get(title);
  if (!notes) throw new Refusal(`${CHANGELOG} has no note under "${titleLine(title)}"`);
  return notes;
}

/** The changelog whose unreleased notes are those of `version`. It throws when there is nothing to release. */
export function releasedAs(version: string, changelog: string): string {
  notesOf(UNRELEASED, changelog);
  return changelog.replace(new RegExp(`^${titleLine(UNRELEASED)}$`, "m"), titleLine(`v${version}`));
}

/**
 * Refuses a changelog where the section of a tag is not what that tag published. `published` gives the changelog of each
 * tag. A merge puts a note written under "Unreleased" in the section of a release made meanwhile, and says nothing: that
 * note would never be told.
 */
export function refuseRewritten(published: ReadonlyMap<string, string>, changelog: string): void {
  const now = sectionsOf(changelog);
  const rewritten = [...published]
    .filter(([tag, then]) => now.get(tag) !== sectionsOf(then).get(tag))
    .map(([tag]) => tag);
  if (rewritten.length > 0)
    throw new Refusal(
      `${CHANGELOG}: the notes of ${rewritten.join(", ")} are published and stay as they were. A new note, or a correction, goes under "${titleLine(UNRELEASED)}".`,
    );
}
