import type { Starter } from "./contenders.ts";
import { watch } from "./sensors.ts";
import { median } from "./stats.ts";
import type { Job } from "./workload.ts";

/** A job that does not end well is asked again, as an agent does, this many times in all. */
const ATTEMPTS = 4;
/** Milliseconds after which a run is given up. */
const RUN_LIMIT = 6 * 60_000;

/** Asks for each job at its time and measures until the last is done. */
export async function replay(jobs: readonly Job[], start: Starter) {
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), RUN_LIMIT);
  const stopWatching = watch();
  const began = performance.now();
  const seconds = () => (performance.now() - began) / 1000;
  let lost = 0;
  const done = await Promise.all(
    jobs.map(async (job) => {
      await Bun.sleep(job.at * 1000);
      for (let attempt = 0; attempt < ATTEMPTS && !stop.signal.aborted; attempt++) {
        if (await start(job, stop.signal)) return { job, ended: seconds(), ok: true };
        lost++;
      }
      return { job, ended: seconds(), ok: false };
    }),
  );
  clearTimeout(limit);
  const small = done.filter(({ job }) => job.small).map(({ job, ended }) => ended - job.at);
  return {
    total: Math.max(...done.map(({ ended }) => ended)),
    smallMedian: median(small),
    smallWorst: Math.max(...small),
    lost,
    unfinished: done.filter(({ ok }) => !ok).length,
    ...stopWatching(),
  };
}
