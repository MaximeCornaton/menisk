import { expect, test } from "bun:test";
import { type Agent, forSystem } from "../../src/adapters/agents.ts";

const agent = (name: string, runsShOnWindows?: true): Agent => ({
  name,
  folder: () => "/x",
  file: "hooks.json",
  ...(runsShOnWindows && { runsShOnWindows }),
});

test("on Windows only an agent whose hooks run sh lines is given the hook", () => {
  const agents = [agent("sh", true), agent("unknown")];
  expect(forSystem(agents, "win32").map(({ name }) => name)).toEqual(["sh"]);
});

test("elsewhere every agent is", () => {
  const agents = [agent("sh", true), agent("unknown")];
  for (const platform of ["darwin", "linux"]) expect(forSystem(agents, platform)).toEqual(agents);
});
