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
/** What each call answers when it is done. */
const DONE = 0;
/**
 * `TCSANOW` of <termios.h>: the change is made at once. The other ways, the one of the runtime among them, first wait
 * until the terminal has read all that was written to it, and on macOS a terminal that stopped reading (a frozen
 * window) then holds the whole process for ever, deaf to every signal, for a few bytes it has not read.
 */
const AT_ONCE = 0;
/**
 * How many times a change is asked for before it is refused. A process in the background that changes the modes is
 * stopped by the system (SIGTTOU), and its call answers as a refusal does once it is continued: only asking again
 * tells the two apart: these calls do not read `errno`, which `bun:ffi` does not give with an answer. Each `bg` in a row uses one up; a terminal
 * that is gone refuses them all at once.
 */
const ASKED_AT_MOST = 16;

/** Whether `change` was made, asked again as long as it may only have been interrupted. */
function made(change: () => number): boolean {
  for (let asked = 0; asked < ASKED_AT_MOST; asked++) if (change() === DONE) return true;
  return false;
}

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
      const raw = new Uint8Array(TERMIOS_ROOM);
      // Read again at each try: the shell may have changed them while the process was stopped.
      const toRaw = () => {
        if (calls.tcgetattr(STDIN, before) !== DONE) {
          throw new Error("the terminal has no modes to read");
        }
        raw.set(before);
        calls.cfmakeraw(raw);
        return calls.tcsetattr(STDIN, AT_ONCE, raw);
      };
      if (!made(toRaw)) throw new Error("the terminal does not take the modes of a screen");
      taken = { calls, before };
    },
    giveBack: () => {
      if (!taken) return;
      const { calls, before } = taken;
      made(() => calls.tcsetattr(STDIN, AT_ONCE, before));
    },
  };
}
