import type { OthersMemory } from "../../domain/holder.ts";
import { BYTES_PER_KB, SECOND } from "../../domain/units.ts";
import { askProgram } from "../ask-program.ts";

/**
 * `top` is setuid root, so it tells the footprint of a process that this user may not read. One sample, and `-F -R`
 * leave out what is slow to work out and not asked for. Its command names are cut, and are not asked for.
 */
const TOP = ["/usr/bin/top", "-l", "1", "-F", "-R", "-stats", "pid,mem"] as const;
/** Three times what a reading takes on a loaded Mac. */
export const TOP_LIMIT = 6 * SECOND;
/** The line of the names of the columns: the figures of the whole machine are above it, the processes below. */
const HEADER = /^PID\s+MEM\s*$/;
/** A pid, its figure and the unit of it; a second sample would add the sign of a change. */
const ROW = /^(\d+)\s+(\d+)([BKMGT])[+-]?\s*$/;
/** The units of `top`, each 1024 of the one before it. */
const UNITS = "BKMGT";

/** The bytes of each process in what `top` printed: none when it is not what was asked for. */
export function parseTop(output: string): OthersMemory {
  const lines = output.split("\n");
  const header = lines.findIndex((line) => HEADER.test(line));
  if (header === -1) return new Map();
  return new Map(
    lines.slice(header + 1).flatMap((line) => {
      const [, pid, figure, unit] = ROW.exec(line) ?? [];
      if (!(pid && figure && unit)) return [];
      return [[Number(pid), Number(figure) * BYTES_PER_KB ** UNITS.indexOf(unit)] as const];
    }),
  );
}

/** See `System.othersMemory`. A test gives another program, and another limit. */
export async function topMemory({
  unwanted,
  command = TOP,
  limit = TOP_LIMIT,
}: {
  unwanted?: AbortSignal | undefined;
  command?: readonly string[];
  limit?: number;
} = {}): Promise<OthersMemory> {
  // The words of `top` are read: no language of the person changes them.
  const env = { ...process.env, LC_ALL: "C" };
  const output = await askProgram(command, { env, limit, unwanted });
  return parseTop(output ?? "");
}
