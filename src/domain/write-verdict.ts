/**
 * Why a path cannot be written, as the system says it when it is asked: it refuses (the rights, a read-only mount or
 * medium), another process holds the file, or it says neither.
 */
export type WriteVerdict = "refused" | "held" | "unknown";

/** Of two answers, the one that comes first here is the one to tell. */
const VERDICT_PRECEDENCE: readonly WriteVerdict[] = ["refused", "held", "unknown"];

export const firstOf = (verdicts: readonly WriteVerdict[]): WriteVerdict =>
  VERDICT_PRECEDENCE.find((verdict) => verdicts.includes(verdict)) ?? "unknown";

const REASONS: Record<WriteVerdict, string | undefined> = {
  refused: "cannot be written",
  held: "held by another process",
  unknown: undefined,
};

/** What the person is told of a verdict, undefined when it says nothing. */
export const reasonOf = (verdict: WriteVerdict): string | undefined => REASONS[verdict];
