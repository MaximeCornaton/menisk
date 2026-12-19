import type { SessionFacts } from "../adapters/agents/agent.ts";
import { openSessions } from "../adapters/agents/index.ts";
import type { FinishedStep, QueueStore } from "../adapters/queue-store.ts";
import type { Lane } from "../domain/queue.ts";
import { MINUTE } from "../domain/rule.ts";
import type { JobStatus, QueueStatus, RunningJobStatus } from "./queue-status.ts";

/** A job of a session, in its lane. A waiting one has its place there. */
export type SessionJob<J> = J & { lane: Lane; place: number };

/** One thread of work: a session of an agent, what it said of itself, and what Menisk saw of it. */
export interface SessionView {
  pid: number;
  name: string | undefined;
  state: { is: "working" | "waits"; since: number } | undefined;
  /** The longest running first. */
  running: SessionJob<RunningJobStatus>[];
  /** The longest waiting first. */
  waiting: SessionJob<JobStatus>[];
  /** What it ran and ended lately, newest first. */
  recent: FinishedStep[];
}

/** How far back a finished job is still a step of the thread: an hour. */
export const RECENT = 60 * MINUTE;
/** How many finished jobs are read for each session: they are grouped, and three groups are shown. */
const READ_STEPS = 30;

/**
 * Every session that runs or waits for a job, has finished one lately or says it waits for the person. Those
 * that run or wait come first, then the others; each group by its latest activity, the newest first. The order
 * moves only when something happens, so the lines of a screen do not jump between two readings.
 */
export function groupBySession(
  { lanes }: QueueStatus,
  open: ReadonlyMap<number, SessionFacts>,
  recent: ReadonlyMap<number, readonly FinishedStep[]>,
  now: number,
): SessionView[] {
  const views = new Map<number, SessionView>();
  const of = (pid: number): SessionView => {
    const known = open.get(pid);
    const view = views.get(pid) ?? {
      pid,
      name: known?.name,
      state: known?.state,
      running: [],
      waiting: [],
      recent: [...(recent.get(pid) ?? [])],
    };
    views.set(pid, view);
    return view;
  };
  for (const { lane, running, waiting } of lanes) {
    for (const job of running) of(job.session).running.push({ ...job, lane, place: 0 });
    for (const [at, job] of waiting.entries())
      of(job.session).waiting.push({ ...job, lane, place: at + 1 });
  }
  for (const [pid, session] of open) if (session.state?.is === "waits") of(pid);
  for (const pid of recent.keys()) of(pid);
  for (const view of views.values()) {
    view.running.sort((a, b) => b.ran - a.ran);
    view.waiting.sort((a, b) => b.waited - a.waited || a.place - b.place);
  }
  const activity = (view: SessionView): number =>
    Math.max(
      ...view.running.map((job) => now - job.ran),
      ...view.waiting.map((job) => now - job.waited),
      ...view.recent.map((step) => step.at),
      view.state?.is === "waits" ? view.state.since : 0,
    );
  const busy = (view: SessionView) => (view.running.length + view.waiting.length > 0 ? 0 : 1);
  return [...views.values()].sort(
    (a, b) => busy(a) - busy(b) || activity(b) - activity(a) || a.pid - b.pid,
  );
}

/** The sessions of a status, as the agents say them, and what each ended lately. */
export async function readSessions(store: QueueStore, status: QueueStatus): Promise<SessionView[]> {
  const now = Date.now();
  const open = await openSessions();
  const recent = store.transaction(() => store.finishedSteps(now - RECENT, READ_STEPS));
  return groupBySession(status, open, recent, now);
}
