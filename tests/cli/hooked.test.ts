import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { AgentHook } from "../../src/app/hook-state.ts";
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
  installed();
});
afterEach(() => machine.stop());

const menisk = (...args: string[]) =>
  machine.result(machine.start([process.execPath, MAIN, ...args]));
const claude = (text: string) => {
  mkdirSync(dirname(settings), { recursive: true });
  writeFileSync(settings, text);
};
/** The program of the hook, where the installer puts it. */
const installed = () => {
  const placed = join(machine.home, ".local", "bin", "menisk");
  mkdirSync(dirname(placed), { recursive: true });
  writeFileSync(placed, "", { mode: 0o755 });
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
  writeFileSync(
    settings,
    JSON.stringify(Object.assign({ disableAllHooks: true }, parseJson(hooked))),
  );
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

test("a file that is not what an agent reads is not said to be without a hook", async () => {
  claude('{ "hooks": "x" }\n');
  expect(await lines()).toContain("The hooks of Claude Code could not be read.");
  rmSync(settings);
  expect(Bun.spawnSync(["mkfifo", settings]).success).toBe(true);
  expect(await lines()).toContain("The hooks of Claude Code could not be read.");
});

// The superuser reads a file whatever its rights say.
test.skipIf(process.getuid?.() === 0)("a file without rights is not said to be read", async () => {
  claude("{}\n");
  chmodSync(settings, 0o000);
  expect(await lines()).toContain("The hooks of Claude Code could not be read.");
});

test("a file that install would leave is said so, and install is not advised", async () => {
  claude('{ "a": 1, "a": 2 }\n');
  expect(await agents()).toMatchObject([{ name: "Claude Code", hook: "none" }]);
  const said = (await lines()).join("\n");
  expect(said).toContain("menisk install leaves the file of Claude Code as it is");
  expect(said).not.toContain("adds the hook");
});

test("a link that install does not write through is said with its reason", async () => {
  claude("{}\n");
  const kept = join(machine.home, "dotfiles.json");
  renameSync(settings, kept);
  symlinkSync(kept, settings);
  expect((await lines()).join(" ")).toContain("Claude Code as it is (it is a link)");
});

test("only a person is told what Codex asks before it runs the hook", async () => {
  const codex = [{ name: "Codex", hook: "on", onceWritten: "open /hooks in Codex." }] as const;
  expect(piped([hookedLine(codex, true)])).toContain("Hooked: Codex. open /hooks in Codex.");
  expect(piped([hookedLine(codex, false)])).not.toContain("/hooks");
  mkdirSync(join(machine.home, ".codex"));
  await menisk("install");
  expect(await agents()).toMatchObject([{ name: "Codex", onceWritten: expect.any(String) }]);
});

test("a hook whose program is not where the installer puts it is said so", async () => {
  claude("{}\n");
  await menisk("install");
  rmSync(join(machine.home, ".local"), { recursive: true });
  expect(await lines()).toContain(
    "Hooked: Claude Code. The program the hook runs, ~/.local/bin/menisk, is not there or cannot be run.",
  );
});

test("a hook of an older form runs the same program, and its loss is said as well", async () => {
  claude("{}\n");
  await menisk("install");
  writeFileSync(settings, readFileSync(settings, "utf8").replace("|| exit 0", "|| exit 1"));
  chmodSync(join(machine.home, ".local", "bin", "menisk"), 0o644);
  expect((await lines()).join(" ")).toContain("is not there or cannot be run");
});

test("the agent that is not hooked is named beside the one that is", async () => {
  claude("{}\n");
  await menisk("install");
  mkdirSync(join(machine.home, ".codex"));
  const said = (await lines()).join("\n");
  expect(said).toContain("Hooked: Claude Code. Not hooked: Codex");
});

test("only a person is told what to type when an agent is not hooked", () => {
  const bare = [{ name: "Claude Code", hook: "none" }] as const;
  expect(piped([hookedLine(bare, true)])).toContain("menisk install adds the hook");
  expect(piped([hookedLine(bare, false)])).not.toContain("menisk install");
});

test.each<AgentHook>([
  { name: "Claude Code", hook: "none", installLeaves: "it is a link" },
  { name: "Claude Code", hook: "unread" },
  { name: "Claude Code", hook: "off", because: "disableAllHooks" },
])(
  "beside an agent that install adds nothing to ($hook), the one it would add to is named",
  (left) => {
    const said = piped([hookedLine([left, { name: "Codex", hook: "none" }], true)]);
    expect(said).toContain("No agent is hooked: menisk install adds the hook to Codex.");
  },
);
