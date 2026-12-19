import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

const machine = new TestMachine();
const bare = mkdtempSync(join(tmpdir(), "menisk-bare-"));
afterAll(async () => {
  await machine.stop();
  rmSync(bare, { recursive: true });
});

test("explain on a machine with no queue creates nothing", async () => {
  const told = await machine.result(machine.menisk("explain", "--", "bun", "test", "a.test.ts"));
  expect(told.code).toBe(0);
  expect(told.output).toContain("class: bun test");
  expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
  expect(readdirSync(join(machine.home, ".menisk"))).toEqual(["rules.json"]);
});

test("explain on a home that has no folder of Menisk makes none", async () => {
  const child = Bun.spawn([MAIN, "explain", "--", "true"], {
    env: { ...process.env, HOME: bare, MENISK_JOB: undefined, MENISK_NO_UPDATE_CHECK: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  await child.exited;
  expect(readdirSync(bare)).toEqual([]);
});
