// Starts a container as `menisk run` would, then waits: for a test that kills it between `ready` and `go`.
// GUARD_PROGRAM names the program that stands for the guard, by default this very menisk.
import { join } from "node:path";
import { system } from "../../src/adapters/system.ts";
import { containersOf } from "../containers.ts";

process.argv[1] =
  process.env.GUARD_PROGRAM ?? join(import.meta.dir, "..", "..", "src", "cli", "main.ts");
const [script = "true"] = process.argv.slice(2);
try {
  const one = await containersOf(system).start(["/bin/sh", "-c", script], process.env);
  console.log(`ready ${one.container.id}`);
  setInterval(() => {}, 1000);
} catch (error) {
  console.log(`none ${error instanceof Error ? error.constructor.name : "?"}`);
}
