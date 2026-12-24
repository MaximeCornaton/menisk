import { homedir } from "node:os";
import { join } from "node:path";

/** The folder of this machine's Menisk. */
export const meniskFolder = () => join(homedir(), ".menisk");

/** A file of it: its databases, its rules. */
export const meniskFile = (name: string) => join(meniskFolder(), name);
