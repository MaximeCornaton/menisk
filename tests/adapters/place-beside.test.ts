import { ptr } from "bun:ffi";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { type FlockCalls, placeBesideOf } from "../../src/adapters/posix/place-beside.ts";
import { system } from "../../src/adapters/system.ts";
import { until } from "../until.ts";

const ADAPTER = join(import.meta.dir, "..", "..", "src", "adapters", "system.ts");
/** Takes the place of the folder it is given, starts a command that lives on, says the pid of the command, and waits. */
const HOLDER = `
const { system } = await import(${JSON.stringify(ADAPTER)});
if (system.placeBeside(process.argv[1]).take() !== "taken") process.exit(1);
console.log(Bun.spawn(["sleep", "99"], { stdout: "ignore" }).pid);
setInterval(() => {}, 1000);
`;

let root: string;
let folder: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-place-"));
  folder = join(root, "menisk");
  mkdirSync(folder);
});
afterEach(() => {
  chmodSync(folder, 0o700);
  rmSync(root, { recursive: true, force: true });
});

const take = () => system.placeBeside(folder).take();
/** As many as a wait of a few minutes makes. */
const ASKS = 100;
/** How many files this process holds open. */
const descriptors = () => readdirSync("/dev/fd").length;

describe("the place beside the queue, as the system gives it", () => {
  test("one holds it, and the next is told so", () => {
    expect([take(), take()]).toEqual(["taken", "held"]);
  });

  test("a folder that nothing can be written in carries it", () => {
    chmodSync(folder, 0o500);
    expect([take(), take()]).toEqual(["taken", "held"]);
  });

  test("a refused ask leaves nothing open", () => {
    expect(take()).toBe("taken");
    const before = descriptors();
    const waiter = system.placeBeside(folder);
    expect(Array.from({ length: ASKS }, () => waiter.take())).not.toContain("taken");
    expect(descriptors()).toBeLessThan(before + ASKS);
  });

  test("a folder that is not there gives none", () => {
    expect(system.placeBeside(join(root, "nothing")).take()).toBe("impossible");
  });

  test("it ends with its holder, killed, while the command it started lives on", async () => {
    const holder = Bun.spawn([process.execPath, "-e", HOLDER, folder], { stdout: "pipe" });
    let command: number | undefined;
    try {
      const { value } = await holder.stdout.getReader().read();
      command = Number(new TextDecoder().decode(value));
      expect(take()).toBe("held");
      holder.kill("SIGKILL");
      await holder.exited;
      // The command is still there: what it did not inherit is all that could still hold the place.
      expect(system.startOf(command)).toBeDefined();
      await until(() => take() === "taken");
    } finally {
      holder.kill("SIGKILL");
      if (command) process.kill(command, "SIGKILL");
    }
  });
});

/** A C library whose `flock` refuses, for the reason `reason`. */
function refusing(reason: number): () => FlockCalls {
  const errno = new Int32Array([reason]);
  return () => ({ flock: () => -1, errnoLocation: () => ptr(errno) });
}

describe("the place beside the queue, from what the C library answers", () => {
  test("only a lock another process holds is held: any other refusal gives no place", () => {
    const answers = [constants.errno.EWOULDBLOCK, constants.errno.ENOTSUP, constants.errno.EBADF];
    expect(answers.map((reason) => placeBesideOf(refusing(reason), folder).take())).toEqual([
      "held",
      "impossible",
      "impossible",
    ]);
  });

  test("a system with no C library to ask gives no place", () => {
    const none = () => {
      throw new Error("no library");
    };
    expect(placeBesideOf(none, folder).take()).toBe("impossible");
  });

  test("a folder made again is the one that is asked for", () => {
    const holder = system.placeBeside(folder);
    const waiter = system.placeBeside(folder);
    expect([holder.take(), waiter.take()]).toEqual(["taken", "held"]);
    renameSync(folder, join(root, "old"));
    mkdirSync(folder);
    expect(waiter.take()).toBe("taken");
  });
});
