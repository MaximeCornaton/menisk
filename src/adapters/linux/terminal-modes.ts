import { dlopen } from "bun:ffi";
import { TERMIOS, terminalModesOf } from "../posix/terminal-modes.ts";
import { fromLibc } from "./libc.ts";

function termios() {
  return fromLibc((name) => dlopen(name, TERMIOS).symbols, "change the modes of the terminal");
}

export const terminalModes = terminalModesOf(termios);
