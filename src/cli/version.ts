import { version } from "../../package.json";
import { b, type Report } from "./terminal/blocks.ts";

/** The one place of the version is package.json: a release is a tag that says the same. */
export const versionNumber: string = version;
export const programVersion = (): Report => ({ doc: [b.summary([`menisk ${versionNumber}`])] });
