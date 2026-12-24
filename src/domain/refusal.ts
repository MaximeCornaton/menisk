import { lasted, type Stamp } from "./awake.ts";
import { HEAD_PATIENCE, type Lane } from "./queue.ts";
import { MINUTE } from "./units.ts";

/** What is refused: a command, for one session in one lane, whichever job of it waits. */
export interface RefusalKey {
  lane: Lane;
  session: number;
  /** Tells two command lines apart and says nothing of either (see `StoredJob`): a refusal may outlive its jobs. */
  commandId: string;
}

/**
 * The refusal of a key: a value object. It belongs to what is refused and not to a job, so a job that is cancelled
 * and queued again keeps what has passed. Its spans are read through `lasted`: two instants are never ordered.
 */
export interface Refusal {
  /** When a job of the key was first the head of its lane. */
  since: Stamp;
  /** When a job of the key was last seen waiting, head or not. */
  seen: Stamp;
  /** The heaviest weight, in GB, seen waiting under the key since it began. */
  weight: number;
}

export type HeldRefusal = RefusalKey & Refusal;

/** The refusals that are written down, by `refusalId`. */
export type Refusals = ReadonlyMap<string, HeldRefusal>;

/** A waiting job, as far as a refusal looks at it. */
type Demand = RefusalKey & { cost: number };

/** `seen` is written again only once it is this old, so a waiting key costs one write a minute. */
export const RENEWED_EVERY = MINUTE;
/**
 * A refusal is forgotten once `seen` is this old. A command line that comes back within the patience it was given
 * keeps what it had spent of it: `seen` may be one renewal late on the job that left, so that is added.
 */
export const FORGOTTEN_AFTER = HEAD_PATIENCE + RENEWED_EVERY;

export function refusalId({ lane, session, commandId }: RefusalKey): string {
  return JSON.stringify([lane, session, commandId]);
}

function stands({ seen }: Refusal, now: Stamp): boolean {
  return lasted(seen, now) < FORGOTTEN_AFTER;
}

/** Milliseconds since the refusal began, null when there is none that stands. */
export function refusedFor(refusal: Refusal | undefined, now: Stamp): number | null {
  return refusal && stands(refusal, now) ? lasted(refusal.since, now) : null;
}

/**
 * What one poll writes of a key that has a job waiting, `weight` being the heaviest of them and `standing` its
 * refusal if one stands: a refusal begins by a head of a lane only, and a standing one is renewed by any waiting job,
 * at once when a heavier one waits. Undefined when there is nothing to write.
 */
function written(
  standing: Refusal | undefined,
  { weight, head }: { weight: number; head: boolean },
  now: Stamp,
): Refusal | undefined {
  if (!standing) return head ? { since: now, seen: now, weight } : undefined;
  if (weight <= standing.weight && lasted(standing.seen, now) < RENEWED_EVERY) return undefined;
  return { since: standing.since, seen: now, weight: Math.max(standing.weight, weight) };
}

/** The keys that have a job waiting, each with the heaviest weight that waits under it. */
function heaviestByKey(waiting: readonly Demand[]): Map<string, Demand> {
  const demands = new Map<string, Demand>();
  for (const job of waiting) {
    const id = refusalId(job);
    const heaviest = demands.get(id);
    if (!heaviest || job.cost > heaviest.cost) demands.set(id, job);
  }
  return demands;
}

/**
 * What one poll changes of the refusals. It ends in two ways and no other: what was refused starts, a job of the
 * key that weighs at least what was refused; or it is forgotten. The forgotten ones are removed by a poll that
 * writes one, so they cost no write of their own.
 */
export function refusalChanges({
  held,
  waiting,
  heads,
  started,
  now,
}: {
  held: Refusals;
  waiting: readonly Demand[];
  /** The first job each lane refuses. */
  heads: readonly RefusalKey[];
  /** The job this poll starts, one of those that waited. */
  started: Demand | undefined;
  now: Stamp;
}): { kept: HeldRefusal[]; ended: RefusalKey[] } {
  const headIds = new Set(heads.map(refusalId));
  const startedId = started && refusalId(started);
  const kept = new Map<string, HeldRefusal>();
  const ended = new Map<string, RefusalKey>();
  for (const [id, { lane, session, commandId, cost }] of heaviestByKey(waiting)) {
    const before = held.get(id);
    const standing = before && stands(before, now) ? before : undefined;
    const after = written(standing, { weight: cost, head: headIds.has(id) }, now);
    const current = after ?? standing;
    if (started && id === startedId && current && started.cost >= current.weight) {
      if (before) ended.set(id, before);
    } else if (after) {
      kept.set(id, { lane, session, commandId, ...after });
    }
  }
  if (kept.size > 0) {
    for (const [id, refusal] of held) {
      if (!kept.has(id) && !stands(refusal, now)) ended.set(id, refusal);
    }
  }
  return { kept: [...kept.values()], ended: [...ended.values()] };
}
