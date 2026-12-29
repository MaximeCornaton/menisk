/**
 * Where Menisk keeps its program and its files, each path from the home of the person. `install.sh` cannot import it:
 * `tests/install-script.test.ts` holds it to these.
 */
import { MENISK } from "./project.ts";

export const PROGRAM_FOLDER = ".local/bin";
export const PROGRAM_IN_HOME = `${PROGRAM_FOLDER}/${MENISK}`;
/** Its databases, its rules. */
export const DATA_FOLDER = `.${MENISK}`;
/** The program as a line for a shell says it: no path is written, the shell reads $HOME, in quotes. */
export const PROGRAM = `"$HOME/${PROGRAM_IN_HOME}"`;
