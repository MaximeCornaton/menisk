// A program that starts `report-priority.ts` as `menisk run` starts a command, at a level it is given:
// `bun launch-priority.ts <folder> <level>`. It runs apart from the tests, because on Windows `launch` lowers the
// process that starts the command.
import { join } from "node:path";
import { launch } from "../../src/adapters/processes.ts";

const [folder = "", level = ""] = process.argv.slice(2);
const report = join(import.meta.dir, "report-priority.ts");
const command = [
  process.execPath,
  "--no-env-file",
  report,
  join(folder, "command"),
  join(folder, "below"),
];
process.exit(await launch(command, process.env, Number(level)).exited);
