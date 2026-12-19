// What an agent does to cancel a command on Windows, as far as it can be told without one: a Node process
// starts Git Bash, which runs `menisk run -- <a tree of processes>`, and ends bash.exe alone (TerminateProcess,
// which is what child.kill() is there). Prints the pid of what it ended. Usage: node cancel.mjs BASH EXE TREE LOG
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const [bash, exe, tree, log] = process.argv.slice(2).map((path) => path.replaceAll("\\", "/"));
const child = spawn(bash, ["-c", '"$1" run -- bun "$2" "$3"; echo done', "_", exe, tree, log], {
  stdio: "ignore",
  env: process.env,
});
const labels = () =>
  existsSync(log) ? new Set(readFileSync(log, "utf8").split("\n").map((line) => line.split(" ")[0])) : new Set();
for (const end = Date.now() + 60_000; labels().size < 5; ) {
  if (Date.now() > end) throw new Error("the tree did not start within 60 s");
  await new Promise((resolve) => setTimeout(resolve, 250));
}
child.kill();
console.log(child.pid);
