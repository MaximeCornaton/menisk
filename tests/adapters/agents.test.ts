import { expect, test } from "bun:test";
import { type Agent, forSystem } from "../../src/adapters/agents/index.ts";
import { posixDialect, windowsDialect } from "../../src/domain/dialect.ts";

// Only what the filter reads is given: the rest of an agent is not its business.
const agent = (name: string, runsShOnWindows?: true) =>
  ({ name, ...(runsShOnWindows && { runsShOnWindows }) }) as Agent;

test("on Windows only an agent whose hooks run sh lines is given the hook", () => {
  const agents = [agent("sh", true), agent("unknown")];
  expect(forSystem(agents, windowsDialect).map(({ name }) => name)).toEqual(["sh"]);
});

test("elsewhere every agent is", () => {
  const agents = [agent("sh", true), agent("unknown")];
  expect(forSystem(agents, posixDialect)).toEqual(agents);
});
