import type { ParseArgsConfig } from "node:util";

/** What `menisk help` says of one command: the name, what it answers, and its options on one line. */
export interface HelpEntry {
  name: string;
  about: string;
  options?: string;
  /** The table its options are read with, for who reads any: a test holds `options` to it. */
  reads?: NonNullable<ParseArgsConfig["options"]>;
}
