/** The pages of the docs, in the order of the switch between them. Their text is in site/text/docs/. */
export interface Doc {
  /** Its name in the words of the site. */
  id: string;
  /** Its plain version, for GitHub. */
  file: string;
  /** Its address under /docs/: the user guide is /docs/ itself. */
  slug: string;
}

export const DOCS: readonly Doc[] = [
  { id: "usage", file: "docs/usage.md", slug: "" },
  { id: "architecture", file: "docs/architecture.md", slug: "architecture" },
];

/** The folder of a page under the site's folder, its language folder included: `docs/architecture`. */
export const folderOf = ({ slug }: Doc) => (slug ? `docs/${slug}` : "docs");
