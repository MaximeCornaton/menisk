// Loaded by every `bun test` run from the root of the repository, before its first file (`bunfig.toml`). A run that the
// door of the tests did not start keeps the 5 s limit of Bun, and ends the tests that start programs: it is refused at
// once, in one line (a throw would print the source around it). Not part of the program.
import { DOOR_MARK } from "./test-mark.ts";

if (process.env[DOOR_MARK] !== String(process.ppid)) {
  console.error("menisk: run the tests with bun scripts/test.ts [file], not bun test");
  process.exit(1);
}
