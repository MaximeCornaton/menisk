/**
 * What a person reads from `menisk status`: the answer, the bar of the memory, then one thread for each session
 * with what it did, what runs for it and what it waits for. A pure function from the data of a reading to a
 * `Doc`: the reading, the refresh and the terminal know nothing of this layout, and a pipe is given `statusDoc`.
 * Only commands that were asked for are here: never a step that Menisk could not have seen.
 */

import type { FinishedStep } from "../adapters/queue-store.ts";
import type { WithHolder } from "../app/memory-holder.ts";
import type { MemoryShares, QueueView, SeenView } from "../app/queue-status.ts";
import { memoryShares } from "../app/queue-status.ts";
import type { SessionView } from "../app/session-view.ts";
import type { StuckPrograms } from "../app/stuck-programs.ts";
import { duration } from "../domain/awake.ts";
import { ANY_COMMAND } from "../domain/default-rules.ts";
import type { Stranded } from "../domain/end-of-place.ts";
import { toldOf, type Used } from "../domain/memory.ts";
import type { Refused } from "../domain/queue.ts";
import { runsOf } from "../domain/runs.ts";
import { modeHead } from "./mode.ts";
import { type Block, b, type Doc, type Step, type Value, v } from "./terminal/blocks.ts";
import { passingStep, shortageBlocks, stationWords } from "./wait-reason-text.ts";

/** The most lines each part of a thread shows. */
export const MOST_LINES = 3;

/**
 * The answer, in the same words wherever it is given: what admission counts, then what still runs without a
 * place (`uncounted`, shown by the live screen only), so that it never says nothing runs above a row that does.
 */
export function summaryLine(lanes: QueueView["status"]["lanes"], uncounted = 0): string {
  const running = lanes.reduce((sum, lane) => sum + lane.running.length, 0);
  const waiting = lanes.reduce((sum, lane) => sum + lane.waiting.length, 0);
  const still =
    uncounted === 0
      ? ""
      : `${uncounted} still ${uncounted === 1 ? "runs, its place" : "run, their places"} freed`;
  if (running + waiting > 0)
    return `${running} running, ${waiting} waiting${still && `; ${still}`}.`;
  return still ? `Nothing holds a place; ${still}.` : "Idle. Nothing runs and nothing waits.";
}

/** What stands for a job on the screen: its class, or its line when no rule describes it and the class says nothing. */
type Told = { class: string; line?: string };
const commandOf = (job: Told) => (job.class === ANY_COMMAND.class ? job.line : undefined);

/** Whether two jobs are told alike, and so may share a line. */
const alike = (a: Told, c: Told) => a.class === c.class && commandOf(a) === commandOf(c);

/** One name for a run of jobs told alike: `tests x3`. */
function nameOf(job: Told, count: number): Value {
  const times = count > 1 ? ` x${count}` : "";
  const command = commandOf(job);
  return command === undefined ? v.text(`${job.class}${times}`) : v.command(`${command}${times}`);
}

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
      const [first] = run;
      const time = sum(run.map((step) => (step.ran === null ? null : duration(step.ran))));
      const why = first.outcome === "passed" || first.outcome === "failed" ? [] : [first.outcome];
      return {
        mark: first.outcome === "passed" ? "passed" : "failed",
        name: nameOf(first, run.length),
        facts: [...(time === undefined ? [] : [v.duration(time)]), ...why.map((one) => ` ${one}`)],
      };
    });
}

/** What a screen says of a job nobody watches: the next sweep stops the first two, and asks again for the third. */
const STRANDED_NOTE: Record<Stranded, string> = {
  "left behind": "left behind, to be stopped",
  abandoned: "abandoned, to be stopped",
  "cannot be read": "cannot be read",
};

/** What a screen says of a job that lives on after its place was freed. */
const NOT_COUNTED_NOTE = "place freed";

/** What runs, with the time of the longest of a run; a job nobody watches, or that no longer holds its place, says so. */
function nowSteps(running: SessionView["running"]): Step[] {
  return runsOf(
    running,
    (a, c) => alike(a, c) && a.stranded === c.stranded && a.counted === c.counted,
  )
    .slice(0, MOST_LINES)
    .map(([first, ...others]) => ({
      mark: "running",
      name: nameOf(first, others.length + 1),
      facts: [
        v.duration(Math.max(first.ran, ...others.map((job) => job.ran))),
        ...(first.stranded ? [` ${STRANDED_NOTE[first.stranded]}`] : []),
        ...(first.counted ? [] : [`, ${NOT_COUNTED_NOTE}`]),
      ],
    }));
}

/**
 * What waits, in the order of the queue, with its place in its lane: a line that groups jobs says every place it
 * covers. A job that holds a lane says what it waits for, and stands alone on its line: a reason belongs to one place.
 * The time it may still be passed goes under it when `MOST_LINES` leave the room: the reason never makes way for it.
 */
function nextSteps(waiting: SessionView["waiting"], heads: ReadonlyMap<number, Refused>): Step[] {
  const runs = runsOf(waiting, (a, c) => alike(a, c) && !heads.has(a.pid) && !heads.has(c.pid));
  const shown: Step[] = [];
  let more = 0;
  for (const run of runs) {
    const [first] = run;
    const head = heads.get(first.pid);
    const step: Step = {
      mark: "waiting",
      name: nameOf(first, run.length),
      facts: [
        v.places(run.map((job) => job.place)),
        ...(head ? [", ", ...stationWords(head)] : []),
      ],
    };
    const lines = [step, ...(head ? passingStep(head) : [])];
    // Full once, full for every run behind: what shows is the start of the queue.
    const room = MOST_LINES - shown.length;
    if (room > 0) shown.push(...lines.slice(0, room));
    else more += run.length;
  }
  return more > 0 ? [...shown, { mark: "more", name: v.text(`+${more} more`), facts: [] }] : shown;
}

function threadOf(session: SessionView, heads: ReadonlyMap<number, Refused>, now: number): Block {
  const you: Step[] =
    session.state?.is === "waits"
      ? [
          {
            mark: "you",
            name: v.text("waits for you"),
            facts: [v.duration(now - session.state.since)],
          },
        ]
      : [];
  return b.thread(v.session(session.pid, session.name), {
    done: doneSteps(session.recent),
    now: nowSteps(session.running),
    next: [...you, ...nextSteps(session.waiting, heads)],
  });
}

/** What the key of a part says it holds now, nothing when no figure is told. */
const usedKey = (one: Used) => {
  const told = toldOf(one);
  return told ? { used: v.used(told) } : {};
};

/**
 * The bar of the memory that jobs may take, and its key: for each part, what is reserved (the shares `serve`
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
                name: nameOf(job, 1),
                reserved: v.size(job.expected),
                ...usedKey(job),
              },
            }
          : {}),
      })),
      { gb: free, look: "free" as const, key: { name: v.text("free"), reserved: v.size(free) } },
      {
        gb: small.expected,
        look: "small" as const,
        key: {
          name: v.text("small"),
          reserved: v.size(small.expected),
          ...usedKey(small),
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
  view: WithHolder<SeenView>;
  sessions: readonly SessionView[];
  stuck?: StuckPrograms | undefined;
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
  const { status, hardware, heads, now, holder } = view;
  const shares = memoryShares(status);
  const hidden = sessions.length - shown.sessions;
  return [
    b.section(summaryLine(status.lanes, view.running.filter((job) => !job.counted).length), [
      v.size(hardware.memory),
      `, ${hardware.cores} cores`,
    ]),
    ...modeHead(status),
    ...shortageBlocks(status.pressure, holder),
    memoryBar(shares, shown.jobs),
    ...sessions.slice(0, shown.sessions).map((session) => threadOf(session, heads, now.wall)),
    ...(hidden > 0
      ? [b.note([`${hidden} more ${hidden === 1 ? "session" : "sessions"} hidden`])]
      : []),
    b.signs(),
    ...extra,
  ];
}
