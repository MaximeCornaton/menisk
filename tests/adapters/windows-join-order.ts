/**
 * What `menisk run` does on Windows, in the order that matters, and the same with a process started first:
 * the wrapper makes its job, starts a command, which starts what will survive it, and ends normally.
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
// The command starts the process that is left behind, writes its pid and ends. It is detached: a child that is
// not is closed by the job that Bun makes in the command for its own children, whatever Menisk does.
const command = Bun.spawn(
  bun(
    `const left = Bun.spawn(${JSON.stringify(bun(WAIT))}, { stdout: "ignore", stderr: "ignore", stdin: "ignore", detached: true });
     left.unref();
     require("node:fs").writeFileSync(${JSON.stringify(out)}, String(left.pid));`,
  ),
  { stdout: "ignore", stderr: "ignore", stdin: "ignore" },
);
await command.exited;
// A normal end of `menisk run`: what the command left behind lives.
job.killOnClose(false);
writeFileSync(`${out}.ended`, "");
process.exit(0);
