// A program that starts `report-priority.ts` as `menisk run` starts a command, at a level it is given:
// `bun launch-priority.ts <folder> <level>`. It runs apart from the tests, because on Windows `launch` lowers the
// process that starts the command.
import { join } from "node:path";
import { belowScreenWith } from "../../src/adapters/posix/priority.ts";
import { launch } from "../../src/adapters/processes.ts";
import { ownPriorities, windowsBelowScreenWith } from "../../src/adapters/windows/priority.ts";
import { onWindows } from "../platform.ts";

const [folder = "", level = ""] = process.argv.slice(2);
const below = onWindows
  ? windowsBelowScreenWith(Number(level), ownPriorities)
  : belowScreenWith(Number(level), Bun.which("nice"));
const report = join(import.meta.dir, "report-priority.ts");
const command = [
  process.execPath,
  "--no-env-file",
  report,
  join(folder, "command"),
  join(folder, "below"),
];
process.exit(await launch(command, process.env, below).exited);
