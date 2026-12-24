import { dlopen } from "bun:ffi";
import { TERMIOS, terminalModesOf } from "../posix/terminal-modes.ts";
import { LIB_SYSTEM } from "./library.ts";

function termios() {
  return dlopen(LIB_SYSTEM, TERMIOS).symbols;
}

export const terminalModes = terminalModesOf(termios);
