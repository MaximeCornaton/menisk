// A program that starts `report-priority.ts` as `menisk run` starts a command: `bun launch-priority.ts <folder>`.
// It runs apart from the tests, because on Windows `launch` lowers the process that starts the command. It writes
// the priority it starts the command from to `<folder>/starter`.
import { writeFileSync } from "node:fs";
import { constants, getPriority, setPriority } from "node:os";
import { join } from "node:path";
import { launch } from "../../src/adapters/processes.ts";
import { onWindows } from "../platform.ts";

const [folder = ""] = process.argv.slice(2);
// Windows lowers the starter to a fixed level, so it starts from normal, whatever the runner of the tests runs at.
if (onWindows) setPriority(constants.priority.PRIORITY_NORMAL);
writeFileSync(join(folder, "starter"), String(getPriority()));
const report = join(import.meta.dir, "report-priority.ts");
const command = [
  process.execPath,
  "--no-env-file",
  report,
  join(folder, "command"),
  join(folder, "below"),
];
process.exit(await launch(command, process.env).exited);
