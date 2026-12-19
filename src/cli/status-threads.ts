/**
 * What a person reads from `menisk status`: the answer, the bar of the memory, then one thread for each session
 * with what it did, what runs for it and what it waits for. A pure function from the data of a reading to a
 * `Doc`: the reading, the refresh and the terminal know nothing of this layout, and a pipe is given `statusDoc`.
 * Only commands that were asked for are here: never a step that Menisk could not have seen.
 */

import type { FinishedStep } from "../adapters/queue-store.ts";
import type { MemoryShares, QueueView, SeenView } from "../app/queue-status.ts";
import { memoryShares } from "../app/queue-status.ts";
import type { SessionView } from "../app/session-view.ts";
import type { Pressure, WaitReason } from "../domain/queue.ts";
import { runsOf } from "../domain/runs.ts";
import { type Block, b, type Doc, type Inline, type Step, v } from "./terminal/blocks.ts";

/** The most lines each part of a thread shows. */
export const MOST_LINES = 3;

export const PRESSURE: Record<Pressure, string | undefined> = {
  normal: undefined,
  warning: "The machine is short of memory: a large job starts only when no other large job runs.",
  critical: "The machine is out of memory: a job starts only when no other runs.",
};

/** The answer, in the same words wherever it is given. */
export function summaryLine(lanes: QueueView["status"]["lanes"]): string {
  const running = lanes.reduce((sum, lane) => sum + lane.running.length, 0);
  const waiting = lanes.reduce((sum, lane) => sum + lane.waiting.length, 0);
  return running + waiting === 0
    ? "Idle. Nothing runs and nothing waits."
    : `${running} running, ${waiting} waiting.`;
}

/** One name for a run of jobs of one class: `tests x3`. */
const labelOf = (name: string, count: number): string => (count > 1 ? `${name} x${count}` : name);

const sum = (numbers: readonly (number | null)[]): number | undefined => {
  const known = numbers.filter((one): one is number => one !== null);
  return known.length === 0 ? undefined : known.reduce((total, one) => total + one, 0);
};

/** What it ended, newest last, the neighbours of one class and outcome in one line with their time together. */
function doneSteps(recent: readonly FinishedStep[]): Step[] {
  return runsOf(recent, (a, c) => a.class === c.class && a.outcome === c.outcome)
    .slice(0, MOST_LINES)
    .reverse()
    .map((run): Step => {
      const [first] = run as [FinishedStep, ...FinishedStep[]];
      const time = sum(run.map((step) => step.ran));
      const why = first.outcome === "passed" || first.outcome === "failed" ? [] : [first.outcome];
      return {
        mark: first.outcome === "passed" ? "passed" : "failed",
        name: labelOf(first.class, run.length),
        facts: [...(time === undefined ? [] : [v.duration(time)]), ...why.map((one) => ` ${one}`)],
      };
    });
}

/** What runs, with the time of the longest of a run; a job left behind by its `menisk run` says so. */
function nowSteps(running: SessionView["running"]): Step[] {
  return runsOf(running, (a, c) => a.class === c.class && a.leftBehind === c.leftBehind)
    .slice(0, MOST_LINES)
    .map((run) => ({
      mark: "running",
      name: labelOf(run[0]?.class ?? "", run.length),
      facts: [
        v.duration(Math.max(...run.map((job) => job.ran))),
        ...(run[0]?.leftBehind ? [" left behind, to be stopped"] : []),
      ],
    }));
}

/** What a waiting job waits for, only as far as `admit` itself says. */
function reasonText(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["when no job runs"];
    case "short of memory":
      return ["when no large job runs"];
    case "at once":
      return [`when one of the ${reason.jobs} ends`];
    case "memory":
      return ["when ", v.size(reason.gb), " more are free"];
  }
}

/**
 * What waits, in the order it is served, with its place in its lane: a line that groups jobs says every place it
 * covers. The first that does not fit says what it waits for.
 */
function nextSteps(
  waiting: SessionView["waiting"],
  reasons: ReadonlyMap<number, WaitReason>,
): Step[] {
  const runs = runsOf(waiting, (a, c) => a.class === c.class && !reasons.has(c.pid));
  const shown = runs.slice(0, MOST_LINES).map((run): Step => {
    const [first] = run as [(typeof waiting)[number], ...(typeof waiting)[number][]];
    const reason = reasons.get(first.pid);
    return {
      mark: "waiting",
      name: labelOf(first.class, run.length),
      facts: [
        v.places(run.map((job) => job.place)),
        ...(reason ? [", ", ...reasonText(reason)] : []),
      ],
    };
  });
  const more = runs.slice(MOST_LINES).reduce((count, run) => count + run.length, 0);
  return more > 0 ? [...shown, { mark: "more", name: `+${more} more`, facts: [] }] : shown;
}

function threadOf(
  session: SessionView,
  reasons: ReadonlyMap<number, WaitReason>,
  now: number,
): Block {
  const you: Step[] =
    session.state?.is === "waits"
      ? [{ mark: "you", name: "waits for you", facts: [v.duration(now - session.state.since)] }]
      : [];
  return b.thread(v.session(session.pid, session.name), {
    done: doneSteps(session.recent),
    now: nowSteps(session.running),
    next: [...you, ...nextSteps(session.waiting, reasons)],
  });
}

/**
 * The bar of the memory that jobs may take, and its key: for each part, what is reserved (the shares `admit`
 * counts) and what the processes use now, a second fact. `keys` is how many running large jobs the key lists.
 */
function memoryBar({ jobs, free, small }: MemoryShares, keys: number): Block {
  return b.bar(
    [
      ...jobs.map((job, at) => ({
        gb: job.expected,
        look: "job" as const,
        ...(at < keys
          ? {
              key: {
                name: job.label,
                reserved: v.size(job.expected),
                ...(job.used === null ? {} : { used: v.size(job.used) }),
              },
            }
          : {}),
      })),
      { gb: free, look: "free" as const, key: { name: "free", reserved: v.size(free) } },
      {
        gb: small.expected,
        look: "small" as const,
        key: {
          name: "small",
          reserved: v.size(small.expected),
          ...(small.used === null ? {} : { used: v.size(small.used) }),
          of: v.size(small.limit),
        },
      },
      { gb: Math.max(0, small.limit - small.expected), look: "free" as const },
    ],
    Math.max(0, jobs.length - keys),
  );
}

/** What one reading gives the layout: nothing more, so that a layout can be changed without touching how it is read. */
export interface ScreenData {
  view: SeenView;
  sessions: readonly SessionView[];
}

/** How much of a screen is shown: the first sessions and the first key lines of running large jobs; the rest is counted. */
export interface Fit {
  sessions: number;
  jobs: number;
}

/** The screen of `data`, showing what `shown` says and saying how many it leaves out. */
export function threadsDoc(
  { view, sessions }: ScreenData,
  extra: readonly Block[] = [],
  shown: Fit = { sessions: sessions.length, jobs: Infinity },
): Doc {
  const { status, hardware, reasons, now } = view;
  const alert = PRESSURE[status.pressure];
  const shares = memoryShares(status);
  const hidden = sessions.length - shown.sessions;
  return [
    b.section(summaryLine(status.lanes), [v.size(hardware.memory), `, ${hardware.cores} cores`]),
    ...(alert ? [b.warning([alert])] : []),
    memoryBar(shares, shown.jobs),
    ...sessions.slice(0, shown.sessions).map((session) => threadOf(session, reasons, now)),
    ...(hidden > 0
      ? [b.note([`${hidden} more ${hidden === 1 ? "session" : "sessions"} hidden`])]
      : []),
    ...extra,
  ];
}
