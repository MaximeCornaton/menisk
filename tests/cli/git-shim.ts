// A git that answers a question of status late while $LOG.slow exists, and nothing once $LOG.blind exists; anything
// else is the real git's. `TestMachine.shimmedGit` puts it in front of the PATH.
import { existsSync } from "node:fs";

const { LOG, REAL_GIT, SLOW_GIT_MS } = process.env;
if (LOG === undefined || REAL_GIT === undefined || SLOW_GIT_MS === undefined)
  throw new Error("the shim of git needs LOG, REAL_GIT and SLOW_GIT_MS");

const args = process.argv.slice(2);
if (args.includes("status")) {
  if (existsSync(`${LOG}.slow`)) Bun.sleepSync(Number(SLOW_GIT_MS));
  if (existsSync(`${LOG}.blind`)) process.exit(0);
}
const git = Bun.spawnSync([REAL_GIT, ...args], { stdio: ["inherit", "inherit", "inherit"] });
process.exit(git.exitCode);
