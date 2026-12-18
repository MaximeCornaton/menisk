import { version } from "../../package.json";
import type { HelpEntry } from "./help-entry.ts";
import { b, type Report } from "./terminal/blocks.ts";

export const VERSION_HELP: HelpEntry = { name: "--version", about: "The version of this program." };

/** The one place of the version is package.json: a release is a tag that says the same. */
export const versionNumber: string = version;
export const programVersion = (): Report => ({ doc: [b.summary([`menisk ${versionNumber}`])] });
