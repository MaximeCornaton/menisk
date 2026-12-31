// What the benchmark reads of the machine: one port, `read`, with one adapter for each system.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readPressure } from "../src/adapters/machine.ts";
import type { Pressure } from "../src/domain/queue.ts";

const BYTES_PER_KIB = 1024;
const BYTES_PER_GIB = 1024 ** 3;

/** The memory of the machine at one instant. The counters only grow since the machine started. */
export interface Reading {
  usedGib: number;
  swappedInGib: number;
  swappedOutGib: number;
  /** Processes the kernel killed for lack of memory; none where the system does not count them. */
  oomKills: number | null;
  /** What else the system counts of the paging, by name, since it started. */
  paging: Record<string, number>;
}

/** One look of a watch, `at` in milliseconds since it began. */
export interface Sample {
  at: number;
  pressure: Pressure;
  reading: Reading;
}

interface System {
  read: () => Reading;
  /** Makes the next run start with no file of the last one in memory. */
  forgetCaches: () => void;
}

/** The number a system's text gives after a name, which fails loudly when the name is not there. */
function field(text: string, name: string): number {
  const found = new RegExp(`^${name}:?\\s+(\\d+)`, "m").exec(text)?.[1];
  if (found === undefined) throw new Error(`the system does not tell ${name}`);
  return Number(found);
}

const gibOfPages = (pages: number, pageBytes: number) => (pages * pageBytes) / BYTES_PER_GIB;

const linux: System = {
  read() {
    const meminfo = readFileSync("/proc/meminfo", "utf8");
    const vmstat = readFileSync("/proc/vmstat", "utf8");
    const used = field(meminfo, "MemTotal") - field(meminfo, "MemAvailable");
    const page = Number(execFileSync("getconf", ["PAGESIZE"], { encoding: "utf8" }));
    return {
      usedGib: (used * BYTES_PER_KIB) / BYTES_PER_GIB,
      swappedInGib: gibOfPages(field(vmstat, "pswpin"), page),
      swappedOutGib: gibOfPages(field(vmstat, "pswpout"), page),
      oomKills: field(vmstat, "oom_kill"),
      paging: { majorFaults: field(vmstat, "pgmajfault") },
    };
  },
  forgetCaches() {
    execFileSync("sudo", ["sh", "-c", "sync; echo 3 > /proc/sys/vm/drop_caches"]);
  },
};

const macos: System = {
  read() {
    const stats = execFileSync("vm_stat", { encoding: "utf8" });
    const page = Number(/page size of (\d+)/.exec(stats)?.[1]);
    const pages = (name: string) => field(stats, name);
    // What Activity Monitor calls memory used: what programs own, what is wired, what the compressor takes.
    const held =
      pages("Anonymous pages") -
      pages("Pages purgeable") +
      pages("Pages wired down") +
      pages("Pages occupied by compressor");
    return {
      usedGib: gibOfPages(held, page),
      swappedInGib: gibOfPages(pages("Swapins"), page),
      swappedOutGib: gibOfPages(pages("Swapouts"), page),
      oomKills: null,
      paging: {
        pageins: pages("Pageins"),
        compressions: pages("Compressions"),
        decompressions: pages("Decompressions"),
      },
    };
  },
  forgetCaches() {
    execFileSync("sudo", ["purge"]);
  },
};

const system = process.platform === "darwin" ? macos : linux;

export const { read, forgetCaches } = system;

const SAMPLE_EVERY = 250;

/** How bad each pressure is: a time under one counts for those below it. */
const WARNING_OR_WORSE: readonly Pressure[] = ["warning", "critical"];

/** Watches the memory until it is stopped, and says what the run did to it. */
export function watch(each: (sample: Sample) => void = () => {}) {
  const first = read();
  let peak = first.usedGib;
  const began = performance.now();
  let last = began;
  let warning = 0;
  let critical = 0;
  const sample = () => {
    const now = performance.now();
    // Weighted by the time since the sample before: a machine that swaps makes the timer late.
    const since = now - last;
    last = now;
    const pressure = readPressure();
    if (WARNING_OR_WORSE.includes(pressure)) warning += since;
    if (pressure === "critical") critical += since;
    const reading = read();
    peak = Math.max(peak, reading.usedGib);
    each({ at: now - began, pressure, reading });
  };
  const timer = setInterval(sample, SAMPLE_EVERY);
  return () => {
    clearInterval(timer);
    sample();
    const end = read();
    const whole = last - began;
    return {
      firstGib: first.usedGib,
      peakGib: Math.max(peak, end.usedGib),
      swappedInGib: end.swappedInGib - first.swappedInGib,
      swappedOutGib: end.swappedOutGib - first.swappedOutGib,
      warningShare: warning / whole,
      criticalShare: critical / whole,
      paging: Object.fromEntries(
        Object.entries(end.paging).map(([name, count]) => [
          name,
          count - (first.paging[name] ?? 0),
        ]),
      ),
      oomKills:
        first.oomKills === null || end.oomKills === null ? null : end.oomKills - first.oomKills,
    };
  };
}
