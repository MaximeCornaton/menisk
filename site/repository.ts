import { MENISK, SOURCE } from "../src/domain/project.ts";
import { queuedCaller } from "../src/domain/queued-form.ts";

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
/**
 * The cost, in GB, of each of the two lines that show a command wait: more than a laptop or a desktop computer holds,
 * so each runs alone, and the second waits for the first, with much memory as with little.
 */
export const DEMO_COST_GB = 1000;
/** The two lines, typed in two terminals. */
const ALONE = queuedCaller(MENISK, "--cost", String(DEMO_COST_GB));
export const DEMO_HOLDS = `${ALONE} sleep 20`;
export const DEMO_WAITS = `${ALONE} echo done`;
