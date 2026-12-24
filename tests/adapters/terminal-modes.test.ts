import { describe, expect, test } from "bun:test";
import { terminalModesOf } from "../../src/adapters/posix/terminal-modes.ts";

/** The C library of a terminal whose modes are one number: what is asked of it is kept, in order. */
function library({ modes = 1, answers = 0 } = {}) {
  const asked: { terminal: number; when: number; modes: number | undefined }[] = [];
  let loads = 0;
  // A change is interrupted `interrupts` times, and each time the shell leaves the modes `meanwhile`.
  const terminal = { modes, answers, interrupts: 0, meanwhile: modes };
  return {
    asked,
    terminal,
    loads: () => loads,
    load: () => {
      loads++;
      return {
        tcgetattr: (_: number, into: Uint8Array) => {
          into[0] = terminal.modes;
          return terminal.answers;
        },
        tcsetattr: (to: number, when: number, from: Uint8Array) => {
          asked.push({ terminal: to, when, modes: from[0] });
          if (terminal.interrupts > 0) {
            terminal.interrupts--;
            terminal.modes = terminal.meanwhile;
            return -1;
          }
          terminal.modes = from[0] ?? 0;
          return terminal.answers;
        },
        cfmakeraw: (into: Uint8Array) => {
          into[0] = RAW;
        },
      };
    },
  };
}

const RAW = 99;
/** `TCSANOW`: the only way to change the modes that waits for nothing. */
const TCSANOW = 0;

describe("the modes of the terminal", () => {
  test("are taken raw and given back as they were found, each at once", () => {
    const { asked, load } = library({ modes: 7 });
    const modes = terminalModesOf(load);
    modes.take();
    modes.giveBack();
    expect(asked).toEqual([
      { terminal: 0, when: TCSANOW, modes: RAW },
      { terminal: 0, when: TCSANOW, modes: 7 },
    ]);
  });

  test("are found again each time they are taken: a shell may have changed them in between", () => {
    const { asked, load, loads, terminal } = library({ modes: 7 });
    const modes = terminalModesOf(load);
    modes.take();
    modes.giveBack();
    terminal.modes = 8;
    modes.take();
    modes.giveBack();
    expect(asked.map(({ modes }) => modes)).toEqual([RAW, 7, RAW, 8]);
    expect(loads()).toBe(1);
  });

  test("load nothing until they are taken, and nothing is given back before", () => {
    const { asked, load, loads } = library();
    terminalModesOf(load).giveBack();
    expect(loads()).toBe(0);
    expect(asked).toEqual([]);
  });

  test("are changed all the same when the change is interrupted, over what the shell set meanwhile", () => {
    const { asked, load, terminal } = library({ modes: 7 });
    const modes = terminalModesOf(load);
    Object.assign(terminal, { interrupts: 2, meanwhile: 8 });
    modes.take();
    expect(terminal.modes).toBe(RAW);
    terminal.interrupts = 1;
    modes.giveBack();
    expect(asked.map(({ modes }) => modes)).toEqual([RAW, RAW, RAW, 8, 8]);
    expect(terminal.modes).toBe(8);
  });

  test("of a terminal that takes no change: it is refused after a bounded number of tries", () => {
    const { load, terminal } = library();
    terminal.interrupts = Number.POSITIVE_INFINITY;
    expect(() => terminalModesOf(load).take()).toThrow(
      "the terminal does not take the modes of a screen",
    );
  });

  test("of a terminal that refuses: taking them throws, giving them back does not", () => {
    const { load, terminal } = library();
    const modes = terminalModesOf(load);
    modes.take();
    terminal.answers = -1;
    expect(() => modes.giveBack()).not.toThrow();
    expect(() => modes.take()).toThrow("the terminal has no modes to read");
  });
});
