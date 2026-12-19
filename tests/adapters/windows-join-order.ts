/**
 * What `menisk run` does on Windows, in the order that matters, and the same with a process started first.
 * Run by tests/adapters/windows-join-order.test.ts: its first argument is the order, its second a file for the pid.
 */
import { writeFileSync } from "node:fs";
import { Job } from "../../src/adapters/windows/job.ts";
import { bun, WAIT } from "../children.ts";

const [order, out = ""] = Bun.argv.slice(2);
// The mutation: any process started before the wrapper joins its job makes Bun create a job of its own.
if (order === "spawn-first") await Bun.spawn(["cmd", "/c", "exit 0"]).exited;
const job = Job.create(`Local\\menisk-order-${crypto.randomUUID()}`);
if (!(job?.killOnClose(true) && job.join())) throw new Error("no job");
const survivor = Bun.spawn(bun(WAIT), { stdout: "ignore", stdin: "ignore" });
survivor.unref();
writeFileSync(out, String(survivor.pid));
// A normal end of `menisk run`: what the command left behind lives.
job.killOnClose(false);
process.exit(0);
