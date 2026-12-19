import { describe, expect, test } from "bun:test";
import { onWindows } from "../../src/adapters/system.ts";
import type { Doc } from "../../src/cli/terminal/blocks.ts";
import { atTerminal, piped } from "../terminal.ts";
import { DOCS } from "./fixtures.ts";

const MODES = [
  ["pipe", (doc: Doc) => piped(doc)],
  ["76 columns", (doc: Doc) => atTerminal(doc, { columns: 76 })],
  ["100 columns", (doc: Doc) => atTerminal(doc, { columns: 100 })],
  ["100 columns, NO_COLOR", (doc: Doc) => atTerminal(doc, { columns: 100, plain: true })],
] as const;

describe("what each command says, in every way it is shown", () => {
  for (const [name, doc] of Object.entries(DOCS)) {
    // The help of `install` names the coding agents it sets up on this system: on Windows, Claude Code alone.
    const one = name === "help" && onWindows ? test.skip : test;
    one.each(MODES)(`${name}, %s`, (_, render) => {
      expect(render(doc)).toMatchSnapshot();
    });
  }

  test("a pipe carries no colour, no padding and no legend", () => {
    for (const doc of Object.values(DOCS)) {
      const text = piped(doc);
      expect(text).not.toContain(String.fromCharCode(27));
      expect(text).not.toMatch(/ {3}|[ \t]$/m);
    }
  });

  test("NO_COLOR keeps the layout and drops every colour", () => {
    for (const doc of Object.values(DOCS)) {
      expect(atTerminal(doc, { plain: true })).not.toContain(String.fromCharCode(27));
    }
  });
});
