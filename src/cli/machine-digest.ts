import { digestAt } from "../adapters/hash.ts";
import { meniskFile } from "./menisk-file.ts";

/** The digest of this machine, keyed by the file of Menisk's folder that holds its key: the one home of that path. */
export const machineDigest = () => digestAt(meniskFile("digest.key"));
