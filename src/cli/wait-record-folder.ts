import { WAIT_RECORD_FOLDER } from "../domain/wait-record.ts";
import { meniskFile } from "./menisk-file.ts";

/** The folder of the record of waits, for the process that writes it and the script that reads it. */
export const waitRecordFolder = (): string => meniskFile(WAIT_RECORD_FOLDER);
