/** Where the source of Menisk is: its releases, the links to its docs and the site start here. */
export const SOURCE = "https://github.com/MaximeCornaton/menisk";
/** The branch a link to a file of the repository follows. */
export const BRANCH = "main";
/** The link to a part of the guide, for a text that sends a person there. */
export const guideAt = (anchor: string) => `${SOURCE}/blob/${BRANCH}/docs/usage.md#${anchor}`;
