import { SOURCE } from "../src/domain/project.ts";

export { onGitHub, SOURCE } from "../src/domain/project.ts";
/** Who made Menisk and its site: said by the footer, the legal page and what a crawler reads. */
export const AUTHOR = {
  name: "Maxime Cornaton",
  url: "https://maximecornaton.github.io/",
} as const;
/** Where the site is served: every absolute address of a page, an image or the sitemap starts here. */
export const SITE = "https://maximecornaton.github.io/menisk/";
/** The program that installs Menisk, in the latest release. */
export const INSTALL_SCRIPT = `${SOURCE}/releases/latest/download/install.sh`;
/** The line a reader types to install it. */
export const INSTALL_LINE = `curl -fsSL ${INSTALL_SCRIPT} | sh`;
