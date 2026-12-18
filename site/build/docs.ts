/** The files of docs/ that become pages of the site, in the order of the switch between them. */
export interface Doc {
  /** Its name in the words of the site, and the name of its file without `.md`. */
  id: string;
  file: string;
  /** Its address under /docs/: the user guide is /docs/ itself. */
  slug: string;
}

export const DOCS: readonly Doc[] = [
  { id: "usage", file: "docs/usage.md", slug: "" },
  { id: "architecture", file: "docs/architecture.md", slug: "architecture" },
];

/** What a link to a page of the docs starts with: the build puts the way back to the site's folder after it. */
export const HOME = "{home}";

/** The folder of a page under the site's folder, its language folder included: `docs/architecture`. */
export const folderOf = ({ slug }: Doc) => (slug ? `docs/${slug}` : "docs");
