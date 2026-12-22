import type { SessionFacts } from "../adapters/agents/agent.ts";
import type { FinishedStep } from "../adapters/queue-store.ts";
import type { Stranded } from "../domain/end-of-place.ts";
import { LANES, type Lane } from "../domain/queue.ts";
import type { JobStatus, RunningJobStatus, SeenView } from "./queue-status.ts";

/** A job of a session, in its lane. A waiting one has its place there. */
export type SessionJob<J> = J & { lane: Lane; place: number };

/** One thread of work: a session of an agent, what it said of itself, and what Menisk saw of it. */
export interface SessionView {
  pid: number;
  name: string | undefined;
  state: { is: "working" | "waits"; since: number } | undefined;
  /** The longest running first (the earliest start). */
  running: (SessionJob<RunningJobStatus> & { counted: boolean; stranded: Stranded | null })[];
  /** In the order they are served: by place in their lane, the lanes, which do not wait for each other, small first. */
  waiting: SessionJob<JobStatus>[];
  /** What it ran and ended lately, newest first. */
  recent: FinishedStep[];
}

/**
 * Every session that runs or waits for a job, has finished one lately or says it waits for the person. Those
 * that run or wait come first, then the others; each group by its latest activity, the newest first. The order
 * moves only when something happens, so the lines of a screen do not jump between two readings.
 */
export function groupBySession(
  { status: { lanes }, running, finished: recent }: SeenView,
  open: ReadonlyMap<number, SessionFacts>,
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
  for (const job of running) of(job.session).running.push({ ...job, place: 0 });
  for (const { lane, waiting } of lanes)
    for (const [at, job] of waiting.entries())
      of(job.session).waiting.push({ ...job, lane, place: at + 1 });
  for (const [pid, session] of open) if (session.state?.is === "waits") of(pid);
  for (const pid of recent.keys()) of(pid);
  for (const view of views.values()) {
    view.running.sort((a, b) => a.startedAt - b.startedAt);
    view.waiting.sort((a, b) => a.place - b.place || LANES.indexOf(a.lane) - LANES.indexOf(b.lane));
  }
  const activity = (view: SessionView): number =>
    Math.max(
      ...view.running.map((job) => job.startedAt),
      ...view.waiting.map((job) => job.queuedAt),
      ...view.recent.map((step) => step.at),
      view.state?.is === "waits" ? view.state.since : 0,
    );
  const busy = (view: SessionView) => (view.running.length + view.waiting.length > 0 ? 0 : 1);
  return [...views.values()].sort(
    (a, b) => busy(a) - busy(b) || activity(b) - activity(a) || a.pid - b.pid,
  );
}
