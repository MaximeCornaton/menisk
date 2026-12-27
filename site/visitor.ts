import type { Hardware } from "../src/domain/machine.ts";

export type Machine = "mac" | "linux" | "windows" | "unknown";

/** The reader's computer, as far as the browser tells: what the whole page speaks of. */
export interface Visitor extends Hardware {
  machine: Machine;
}

/** The memory a browser tells is rounded to a power of two, and this much often means "this much or more": up to it, it
    says nothing. */
const SAYS_NOTHING_UP_TO = 8;

/** When the browser says nothing: a common Mac. */
const USUAL: Hardware = { memory: 16, cores: 10 };

function machineOf(userAgent: string): Machine {
  // On a phone or a tablet, as when the browser says nothing of itself (the build's, kit/build/written.ts), the page speaks
  // of the computer where Menisk will be installed.
  if (!userAgent || /iPhone|iPad|Android|Mobile/.test(userAgent)) return "unknown";
  if (/Windows/.test(userAgent)) return "windows";
  if (/Linux|X11/.test(userAgent)) return "linux";
  return "mac";
}

function read(): Visitor {
  const machine = machineOf(navigator.userAgent);
  if (machine === "unknown") return { machine, ...USUAL };
  // Told by Chrome and its kin only.
  const told =
    "deviceMemory" in navigator && typeof navigator.deviceMemory === "number"
      ? navigator.deviceMemory
      : 0;
  // Threads, not cores: the closest the browser tells.
  const cores = navigator.hardwareConcurrency || USUAL.cores;
  return { machine, memory: told > SAYS_NOTHING_UP_TO ? told : USUAL.memory, cores };
}

/** Read once: every section shows the same computer. */
export const VISITOR: Visitor = read();

/** What the page says, and after it what only a reader on Windows needs. */
export const saidToVisitor = (said: string, onWindows: string): string =>
  VISITOR.machine === "windows" ? `${said} ${onWindows}` : said;
