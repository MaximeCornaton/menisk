import { version } from "../../package.json";

export const VERSION_HELP = `menisk --version
  The version of this program.`;

/** The one place of the version is package.json: a release is a tag that says the same. */
export const programVersion = () => `menisk ${version}`;
