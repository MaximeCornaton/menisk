// A command that starts a child, which starts a grandchild: each writes its pid to the file it is given, then waits.
// Usage: bun tree.ts FILE [level]
import { appendFileSync } from "node:fs";

const [file = "", level = "command"] = Bun.argv.slice(2);
appendFileSync(file, `${process.pid}\n`);
if (level === "command") Bun.spawn([process.execPath, import.meta.path, file, "child"], { stdout: "ignore" });
if (level === "child") Bun.spawn([process.execPath, import.meta.path, file, "grandchild"], { stdout: "ignore" });
await Bun.sleep(120_000);
