import { SOURCE } from "../src/domain/project.ts";

export { BRANCH, SOURCE } from "../src/domain/project.ts";
/** Where the site is served: every absolute address of a page, an image or the sitemap starts here. */
export const SITE = "https://maximecornaton.github.io/menisk/";
/** The program that installs Menisk, in the latest release. */
export const INSTALL_SCRIPT = `${SOURCE}/releases/latest/download/install.sh`;
/** The line a reader types to install it. */
export const INSTALL_LINE = `curl -fsSL ${INSTALL_SCRIPT} | sh`;
