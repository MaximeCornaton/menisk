import { FFIType } from "bun:ffi";
import type { TerminalModes } from "../../domain/terminal-modes.ts";

const { i32, ptr, void: nothing } = FFIType;

/** The calls of <termios.h> that the modes of a terminal need, as `dlopen` binds them. */
export const TERMIOS = {
  tcgetattr: { args: [i32, ptr], returns: i32 },
  tcsetattr: { args: [i32, i32, ptr], returns: i32 },
  cfmakeraw: { args: [ptr], returns: nothing },
} as const;

/** The same calls, bound: each fills or reads a `struct termios` that only the C library looks into. */
export interface TermiosCalls {
  tcgetattr: (terminal: number, into: Uint8Array) => number;
  tcsetattr: (terminal: number, when: number, from: Uint8Array) => number;
  cfmakeraw: (modes: Uint8Array) => void;
}

const STDIN = 0;
/** More than a `struct termios` takes on any system (72 bytes on macOS, 60 on Linux). */
const TERMIOS_ROOM = 256;
/**
 * `TCSANOW` of <termios.h>: the change is made at once. The other ways, `setRawMode` of the runtime among them, first
 * wait until the terminal has read all that was written to it, and on macOS a terminal that stopped reading (a frozen
 * window, Ctrl-S) then holds the whole process for ever, deaf to every signal, for a few bytes it has not read.
 */
const AT_ONCE = 0;

/**
 * The modes of the terminal through the C library that `load` binds, by the first `take`: a command that opens no
 * screen loads nothing.
 */
export function terminalModesOf(load: () => TermiosCalls): TerminalModes {
  let taken: { calls: TermiosCalls; before: Uint8Array } | undefined;
  return {
    take: () => {
      const calls = taken?.calls ?? load();
      const before = new Uint8Array(TERMIOS_ROOM);
      if (calls.tcgetattr(STDIN, before) !== 0)
        throw new Error("the terminal has no modes to read");
      const raw = before.slice();
      calls.cfmakeraw(raw);
      if (calls.tcsetattr(STDIN, AT_ONCE, raw) !== 0) {
        throw new Error("the terminal does not take the modes of a screen");
      }
      taken = { calls, before };
    },
    giveBack: () => {
      taken?.calls.tcsetattr(STDIN, AT_ONCE, taken.before);
    },
  };
}
