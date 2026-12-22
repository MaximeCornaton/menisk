import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { parseJson } from "../../src/domain/json.ts";
import { awakeOf } from "../support.ts";

setDefaultTimeout(30_000);

const CLOCK = join(import.meta.dir, "..", "..", "src", "adapters", "clock.ts");
const BOOT_SPAN = 100 * 365 * 24 * 3_600_000;

test("the real clock reads the awake time, which never goes back and is less than the calendar since the boot", () => {
  const first = clock.now();
  const second = clock.now();
  expect(clock.unread).toBeUndefined();
  expect(awakeOf(second)).toBeGreaterThanOrEqual(awakeOf(first));
  expect(second.wall).toBeGreaterThanOrEqual(first.wall);
  expect(second.local).toBeGreaterThanOrEqual(first.local);
  expect(awakeOf(first)).toBeGreaterThan(0);
  expect(awakeOf(first)).toBeLessThan(BOOT_SPAN);
});

test.skipIf(process.platform !== "darwin")(
  "on macOS it is the uptime clock of the system",
  async () => {
    const { libSystem } = await import("../../src/adapters/macos/libsystem.ts");
    const CLOCK_UPTIME_RAW = 8;
    const before = Number(libSystem.clock_gettime_nsec_np(CLOCK_UPTIME_RAW)) / 1e6;
    const read = awakeOf(clock.now());
    const after = Number(libSystem.clock_gettime_nsec_np(CLOCK_UPTIME_RAW)) / 1e6;
    expect(read).toBeGreaterThanOrEqual(Math.floor(before));
    expect(read).toBeLessThanOrEqual(after);
  },
);

test("two processes read one awake clock: what a child reads lies between two readings of its parent", async () => {
  const script = `const { clock } = await import(${JSON.stringify(CLOCK)}); console.log(JSON.stringify(clock.now().awake));`;
  const before = awakeOf(clock.now());
  const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "inherit" });
  const told = parseJson(await new Response(child.stdout).text());
  await child.exited;
  const after = awakeOf(clock.now());
  const read = told;
  if (typeof read !== "number") throw new Error("the child did not tell a number");
  expect(read).toBeGreaterThanOrEqual(before);
  expect(read).toBeLessThanOrEqual(after);
});
