import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BYTES_PER_KIB = 1024;
const BYTES_PER_GIB = 1024 ** 3;

/** The memory of the machine at one instant. The counters only grow since the machine started. */
export interface Reading {
  usedGib: number;
  /** Swapped in and out. */
  swappedGib: number;
  /** Processes the kernel killed for lack of memory; none where the system does not count them. */
  oomKills: number | null;
}

function linux(): Reading {
  const meminfo = readFileSync("/proc/meminfo", "utf8");
  const vmstat = readFileSync("/proc/vmstat", "utf8");
  const field = (text: string, name: string) =>
    Number(new RegExp(`^${name}:?\\s+(\\d+)`, "m").exec(text)?.[1] ?? Number.NaN);
  const used = field(meminfo, "MemTotal") - field(meminfo, "MemAvailable");
  const pages = field(vmstat, "pswpin") + field(vmstat, "pswpout");
  const page = Number(execFileSync("getconf", ["PAGESIZE"], { encoding: "utf8" }));
  return {
    usedGib: (used * BYTES_PER_KIB) / BYTES_PER_GIB,
    swappedGib: (pages * page) / BYTES_PER_GIB,
    oomKills: field(vmstat, "oom_kill"),
  };
}

function macos(): Reading {
  const stats = execFileSync("vm_stat", { encoding: "utf8" });
  const page = Number(/page size of (\d+)/.exec(stats)?.[1]);
  const pages = (name: string) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(stats)?.[1]);
  const held =
    pages("Pages active") + pages("Pages wired down") + pages("Pages occupied by compressor");
  return {
    usedGib: (held * page) / BYTES_PER_GIB,
    swappedGib: ((pages("Swapins") + pages("Swapouts")) * page) / BYTES_PER_GIB,
    oomKills: null,
  };
}

export const read: () => Reading = process.platform === "darwin" ? macos : linux;

const SAMPLE_EVERY = 250;

/** Watches the memory until it is stopped, and says what the run did to it. */
export function watch() {
  const first = read();
  let peak = first.usedGib;
  const timer = setInterval(() => {
    peak = Math.max(peak, read().usedGib);
  }, SAMPLE_EVERY);
  return () => {
    clearInterval(timer);
    const last = read();
    return {
      firstGib: first.usedGib,
      peakGib: Math.max(peak, last.usedGib),
      swappedGib: last.swappedGib - first.swappedGib,
      oomKills:
        first.oomKills === null || last.oomKills === null ? null : last.oomKills - first.oomKills,
    };
  };
}
