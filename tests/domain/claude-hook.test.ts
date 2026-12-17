import { describe, expect, test } from "bun:test";
import { addHook, hookCommand, hookEntry, removeHook } from "../../src/domain/claude-hook.ts";

const COMMAND = hookCommand("/home/ann");
const OURS = hookEntry(COMMAND);
const OTHER = { type: "command", command: "/home/ann/bin/audit-bash", timeout: 5 };
const HERS = { matcher: "Bash", hooks: [OTHER] };
const MINE = { matcher: "Bash", hooks: [OURS] };

/** The settings of a person, the way Claude Code writes them. */
const SETTINGS = {
  permissions: { allow: ["Bash(git status *)"] },
  hooks: {
    PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "format-it" }] }],
    PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "check-it" }] }, HERS],
  },
  model: "sonnet",
  theme: "light",
};

/** Equal in content and in the order of its keys, which is what stays in the person's file. */
const text = (value: unknown) => JSON.stringify(value);

function added(settings: unknown) {
  const done = addHook(settings, COMMAND);
  if (done.status === "unusable") throw new Error("unusable");
  return done;
}

describe("the hook is the line the settings of Menisk always had", () => {
  test("it runs the program of ~/.local/bin and lets everything pass on a failure", () => {
    expect(COMMAND).toBe("/home/ann/.local/bin/menisk hook || exit 1");
    expect(OURS).toEqual({ type: "command", command: COMMAND, timeout: 2 });
  });
});

describe("addHook", () => {
  test("empty settings get the hook and nothing else", () => {
    expect(added({})).toEqual({
      status: "added",
      settings: { hooks: { PreToolUse: [MINE] } },
    });
  });

  test("another hook on Bash stays first and untouched, ours is a group of its own after it", () => {
    const { status, settings } = added({ hooks: { PreToolUse: [HERS] } });
    expect([status, settings]).toEqual(["added", { hooks: { PreToolUse: [HERS, MINE] } }]);
  });

  test("other matchers, other events, other keys and their order stay", () => {
    const { settings } = added(SETTINGS);
    expect(Object.keys(settings)).toEqual(["permissions", "hooks", "model", "theme"]);
    expect(Object.keys(settings.hooks as object)).toEqual(["PostToolUse", "PreToolUse"]);
    expect(settings).toEqual({
      ...SETTINGS,
      hooks: { ...SETTINGS.hooks, PreToolUse: [...SETTINGS.hooks.PreToolUse, MINE] },
    });
  });

  test("it does not change what it was given", () => {
    const before = text(SETTINGS);
    added(SETTINGS);
    expect(text(SETTINGS)).toBe(before);
  });

  test("with our hook already there, nothing changes, and it is the same object", () => {
    const first = added(SETTINGS).settings;
    const second = addHook(first, COMMAND);
    expect(second).toEqual({ status: "already", settings: first });
    expect(second.status === "already" && second.settings === first).toBe(true);
  });

  test.each([
    ["without the exit", "/home/ann/.local/bin/menisk hook"],
    ["by its name", "menisk hook"],
    ["from another folder", "/old/place/bin/menisk hook || exit 1"],
  ])("an older form, %s, is rewritten where it stands", (_, command) => {
    const old = { type: "command", command, timeout: 5, other: true };
    const settings = { hooks: { PreToolUse: [HERS, { matcher: "Bash", hooks: [OTHER, old] }] } };
    const done = added(settings);
    expect(done.status).toBe("updated");
    expect(done.settings).toEqual({
      hooks: { PreToolUse: [HERS, { matcher: "Bash", hooks: [OTHER, OURS] }] },
    });
  });

  test("a command that only ends like ours is not ours", () => {
    const wrapped = { type: "command", command: "nice menisk hook" };
    const { status, settings } = added({
      hooks: { PreToolUse: [{ matcher: "Bash", hooks: [wrapped] }] },
    });
    expect([status, settings.hooks]).toEqual([
      "added",
      { PreToolUse: [{ matcher: "Bash", hooks: [wrapped] }, MINE] },
    ]);
  });

  test("twice is once", () => {
    const once = added(SETTINGS).settings;
    expect(text(added(once).settings)).toBe(text(once));
  });

  test.each([
    ["settings that are a list", []],
    ["settings that are nothing", null],
    ["hooks that are a list", { hooks: [] }],
    ["PreToolUse that is an object", { hooks: { PreToolUse: {} } }],
    ["a group that is a text", { hooks: { PreToolUse: ["x"] } }],
    [
      "a group whose hooks are not a list",
      { hooks: { PreToolUse: [{ matcher: "Bash", hooks: 1 }] } },
    ],
  ])("%s are left alone", (_, settings) => {
    expect(addHook(settings, COMMAND)).toEqual({ status: "unusable" });
  });
});

describe("removeHook", () => {
  test("takes back what addHook added: the settings are as they were", () => {
    for (const before of [{}, { model: "sonnet" }, { hooks: { PreToolUse: [HERS] } }, SETTINGS]) {
      const removed = removeHook(added(before).settings);
      expect(removed.status).toBe("removed");
      expect(text("settings" in removed ? removed.settings : 0)).toBe(text(before));
    }
  });

  test("leaves the other hooks of the same group", () => {
    const settings = { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [OTHER, OURS] }] } };
    expect(removeHook(settings)).toEqual({
      status: "removed",
      settings: { hooks: { PreToolUse: [HERS] } },
    });
  });

  test("takes back every form of it, in every group", () => {
    const old = { type: "command", command: "menisk hook" };
    const settings = {
      model: "x",
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [old] }, HERS, { matcher: "*", hooks: [OURS] }],
      },
    };
    expect(removeHook(settings)).toEqual({
      status: "removed",
      settings: { model: "x", hooks: { PreToolUse: [HERS] } },
    });
  });

  test("without our hook, nothing changes, and it is the same object", () => {
    for (const settings of [{}, SETTINGS, { hooks: {} }, { hooks: { PreToolUse: [] } }]) {
      const done = removeHook(settings);
      expect(done.status === "absent" && done.settings === settings).toBe(true);
    }
  });

  test("a group of others that was empty before stays", () => {
    const settings = { hooks: { PreToolUse: [{ matcher: "Edit", hooks: [] }, MINE] } };
    expect(removeHook(settings)).toEqual({
      status: "removed",
      settings: { hooks: { PreToolUse: [{ matcher: "Edit", hooks: [] }] } },
    });
  });

  test("hooks it cannot read are left alone", () => {
    expect(removeHook({ hooks: [] })).toEqual({ status: "unusable" });
  });
});
