import type { Hardware } from "../src/domain/machine.ts";

export type Machine = "mac" | "linux" | "windows" | "phone";

/** The reader's computer, as far as the browser tells: what the whole page speaks of. */
export interface Visitor extends Hardware {
  machine: Machine;
}

declare global {
  interface Navigator {
    /** Chrome and its kin only. */
    readonly deviceMemory?: number;
  }
}

/** When the browser says nothing: a common Mac. */
const USUAL: Hardware = { memory: 16, cores: 10 };

function machineOf(userAgent: string): Machine {
  // On a phone or a tablet the page speaks of the computer where Menisk will be installed.
  if (/iPhone|iPad|Android|Mobile/.test(userAgent)) return "phone";
  if (/Windows/.test(userAgent)) return "windows";
  if (/Linux|X11/.test(userAgent)) return "linux";
  return "mac";
}

function read(): Visitor {
  const machine = machineOf(navigator.userAgent);
  if (machine === "phone") return { machine, ...USUAL };
  // Rounded to a power of two, by Chrome and its kin only; 8 often means "8 or more", so it says nothing.
  const { deviceMemory = 0 } = navigator;
  // Threads, not cores: the closest the browser tells.
  const cores = navigator.hardwareConcurrency || USUAL.cores;
  return { machine, memory: deviceMemory > 8 ? deviceMemory : USUAL.memory, cores };
}

/** Read once: every section shows the same computer. */
export const VISITOR: Visitor = read();
