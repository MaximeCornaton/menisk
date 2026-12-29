/** The name of the program, as a shell finds it. */
export const MENISK = "menisk";
/** Where the source of Menisk is: its releases, the links to its docs and the site start here. */
export const SOURCE = "https://github.com/MaximeCornaton/menisk";
/** The branch a link to a file of the repository follows. */
const BRANCH = "main";
/** Where to read and change a file of the repository. */
export const onGitHub = (path: string) => `${SOURCE}/blob/${BRANCH}/${path}`;
/** The parts of the guide that the program sends a person to, by the anchor of their title. */
export const GUIDE_PARTS = ["permission-rules", "your-own-rules"] as const;
/** The link to a part of the guide, for a text that sends a person there. */
export const guideAt = (part: (typeof GUIDE_PARTS)[number]) => onGitHub(`docs/usage.md#${part}`);
