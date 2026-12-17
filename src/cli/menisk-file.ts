import { homedir } from "node:os";
import { join } from "node:path";

/** A file of this machine's Menisk: its databases, its rules. */
export const meniskFile = (name: string) => join(homedir(), ".menisk", name);
