import { homedir } from "node:os";
import { join } from "node:path";
import { DATA_FOLDER } from "../domain/places.ts";

/** A file of this machine's Menisk: its databases, its rules. */
export const meniskFile = (name: string) => join(homedir(), DATA_FOLDER, name);
