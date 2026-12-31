import { join } from "node:path";
import { linuxAt } from "../../src/adapters/linux/system.ts";
import { namedBy } from "./naming.ts";

/**
 * Loaded before the program: it names its processes as a Linux whose /proc shows none of them does. The rest of the
 * machine is the real one.
 */
await namedBy(() => linuxAt(join(import.meta.dir, "no-proc")).startOf);
