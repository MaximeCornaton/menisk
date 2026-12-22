import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { until } from "../until.ts";
import { TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

/** What a holder lives as, and its flag for the pid it watches, on the two systems. */
const HOLDER = process.platform === "darwin" ? "caffeinate" : "systemd-inhibit";
const HAS_HOLDER = Bun.which(HOLDER) !== null;
const ON_MACOS = process.platform === "darwin";
/** Longer than a run of `true` takes on a busy machine; a run that never ends is a hang, not a slow run. */
const EXIT_BOUND_MS = 15_000;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const sh = (script: string) => ["--", "/bin/sh", "-c", script];

async function processes(): Promise<string> {
  const listing = Bun.spawn(["ps", "-axo", "args"], { stdout: "pipe" });
  return new Response(listing.stdout).text();
}

/** The pids that macOS says a `caffeinate` asserts on behalf of. */
async function held(): Promise<number[]> {
  const listing = Bun.spawn(["pmset", "-g", "assertions"], { stdout: "pipe" });
  const text = await new Response(listing.stdout).text();
  return [...text.matchAll(/caffeinate asserting on behalf of Process ID (\d+)/g)].map((one) =>
    Number(one[1]),
  );
}

describe.skipIf(!HAS_HOLDER)("the holder of a run", () => {
  test("a run ends by itself, and no holder is left behind it", async () => {
    const wrapper = machine.menisk("run", "--", "true");
    const bound = Bun.sleep(EXIT_BOUND_MS).then(() => "hung");
    expect(await Promise.race([wrapper.exited, bound])).toBe(0);
    const watching = new RegExp(`${HOLDER}.*(-w|--pid=)\\s?${wrapper.pid}\\b`);
    expect(await until(async () => !watching.test(await processes()) && "gone")).toBe("gone");
  });
});

describe.skipIf(!ON_MACOS)("what macOS says while a job waits and runs", () => {
  test("idle sleep is held for a job that runs and for one that waits, and for none after", async () => {
    const running = machine.menisk(
      "run",
      "--cost",
      "1000",
      ...sh("echo start >> $LOG; exec sleep 60"),
    );
    await until(() => machine.logged().length === 1);
    const waiting = machine.menisk("run", "--cost", "2", ...sh("true"));
    const line = new TextDecoder().decode((await waiting.stderr.getReader().read()).value);
    expect(line).toContain("waiting, place 1");
    await until(async () => {
      const pids = await held();
      return pids.includes(running.pid) && pids.includes(waiting.pid);
    });
    running.kill("SIGTERM");
    waiting.kill("SIGTERM");
    await Promise.all([running.exited, waiting.exited]);
    await until(async () => {
      const pids = await held();
      return !pids.includes(running.pid) && !pids.includes(waiting.pid);
    });
  });
});
