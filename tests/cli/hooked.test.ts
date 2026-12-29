import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hookedLine } from "../../src/cli/hooked-line.ts";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { piped } from "../terminal.ts";
import { MAIN, TestMachine } from "./machine.ts";

let machine: TestMachine;
let settings: string;
beforeEach(() => {
  machine = new TestMachine();
  settings = join(machine.home, ".claude", "settings.json");
});
afterEach(() => machine.stop());

const menisk = (...args: string[]) =>
  machine.result(machine.start([process.execPath, MAIN, ...args]));
const claude = (text: string) => {
  mkdirSync(dirname(settings), { recursive: true });
  writeFileSync(settings, text);
};
const lines = async () => (await menisk("status")).output.split("\n");
const agents = async () => jsonAt(parseJson((await menisk("status", "--json")).output), "agents");

test("status says whether an agent is hooked, before and after install and uninstall", async () => {
  expect(await lines()).toContain("No agent is hooked.");
  expect(await agents()).toEqual([]);
  claude("{}\n");
  expect(await lines()).toContain("No agent is hooked.");
  expect(await agents()).toEqual([{ name: "Claude Code", hook: "none" }]);
  await menisk("install");
  expect(await lines()).toContain("Hooked: Claude Code.");
  expect(await agents()).toEqual([{ name: "Claude Code", hook: "on" }]);
  await menisk("uninstall");
  expect(await lines()).toContain("No agent is hooked.");
});

test("a hook that is switched off, or a file that cannot be read, is not said to be hooked", async () => {
  claude("{}\n");
  await menisk("install");
  const hooked = readFileSync(settings, "utf8");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(hooked), disableAllHooks: true }));
  expect(await lines()).toContain("Hooks are off in Claude Code (disableAllHooks).");
  writeFileSync(settings, "{ // a comment\n}\n");
  expect(await lines()).toContain("The hooks of Claude Code could not be read.");
});

test("a settings file kept elsewhere behind a link is read where the agent reads it", async () => {
  claude("{}\n");
  await menisk("install");
  const kept = join(machine.home, "dotfiles.json");
  renameSync(settings, kept);
  symlinkSync(kept, settings);
  expect(await lines()).toContain("Hooked: Claude Code.");
});

test("only a person is told what to type when no agent is hooked", () => {
  expect(piped([hookedLine([], true)])).toContain("menisk install adds the hook");
  expect(piped([hookedLine([], false)])).not.toContain("menisk install");
});
