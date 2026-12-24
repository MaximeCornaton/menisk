/** The file, from the root of the repository. */
export const CHANGELOG = "CHANGELOG.md";
/** What the next release brings, until the release gives it its version. */
const UNRELEASED = "Unreleased";
const TITLE = /^## (.+)$/;

/** The notes of each section, by title, in the order of the file. A title is there once. */
export function sectionsOf(changelog: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let notes: string[] | undefined;
  for (const line of changelog.split("\n")) {
    const title = TITLE.exec(line)?.[1];
    if (title === undefined) {
      notes?.push(line);
      continue;
    }
    if (sections.has(title)) throw new Error(`the changelog has two sections "${title}"`);
    notes = [];
    sections.set(title, notes);
  }
  return new Map([...sections].map(([title, lines]) => [title, lines.join("\n").trim()]));
}

/** The notes under a title. It throws when there are none: a release says what it brings. */
export function notesOf(title: string, changelog: string): string {
  const notes = sectionsOf(changelog).get(title);
  if (!notes) throw new Error(`the changelog has no note under "## ${title}"`);
  return notes;
}

/** The changelog whose unreleased notes are those of `version`. It throws when there is nothing to release. */
export function releasedAs(version: string, changelog: string): string {
  notesOf(UNRELEASED, changelog);
  return changelog.replace(new RegExp(`^## ${UNRELEASED}$`, "m"), `## v${version}`);
}

/**
 * The released sections that a change adds to, edits or removes. A merge puts a note written under "Unreleased" in the
 * section of a release made meanwhile, and says nothing: that note would never be told.
 */
export function releasesTouched(before: string, after: string): string[] {
  const now = sectionsOf(after);
  return [...sectionsOf(before)]
    .filter(([title, notes]) => title !== UNRELEASED && now.get(title) !== notes)
    .map(([title]) => title);
}
