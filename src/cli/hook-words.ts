import type { Change } from "../app/change-hook-file.ts";
import type { HookShape } from "../domain/hook-file.ts";
import { type Inline, v } from "./terminal/blocks.ts";

/** What to add to the hooks of an agent by hand, on one line. */
export const hookByHand = ({ event, grouped, tool, entry, top }: HookShape) =>
  JSON.stringify({
    ...top,
    hooks: { [event]: [grouped ? { matcher: tool, hooks: [entry] } : entry] },
  });

/** What to delete by hand. */
export const hookLine = (shape: HookShape) => shape.line;

type Left = Extract<Change<never>, { status: "left" }>;

/**
 * What install and uninstall say of a file they could not change: the same wherever it came from. A folder on
 * the way that is a link is named, and the hook is never asked to go to a file that is not there: `where` says
 * where it goes by hand ("it", or the folder the link leads to).
 */
export function leftAsIs(change: Left, file: string): { path: string; why: Inline; where: Inline } {
  if (change.at) {
    return {
      path: change.at,
      why: ["Left as it is, because it is a link, so nothing was written through it."],
      where: ["a .json file in the folder ", v.path(change.at), " leads to"],
    };
  }
  return { path: file, why: [`Left as it is, because ${change.because}.`], where: ["it"] };
}

const agentsOf = (count: number) => `${count} coding agent${count === 1 ? "" : "s"}`;

type Sentence = (agents: string, told: { count: number; all: boolean }) => string;

/**
 * The sentences of install and uninstall: one for each thing that became of the hook, with the agents it became so
 * in, in the order of `said`; those left as they were come last.
 */
export function hookSummary<Status extends string>(
  results: readonly { done: { status: Status | "left" } }[],
  said: readonly (readonly [Status, Sentence])[],
): string {
  const left: Sentence = (agents, { count }) =>
    `Left ${agents} as ${count === 1 ? "it is" : "they are"}.`;
  const every: readonly (readonly [Status | "left", Sentence])[] = [...said, ["left", left]];
  return every
    .flatMap(([status, sentence]) => {
      const count = results.filter(({ done }) => done.status === status).length;
      return count ? [sentence(agentsOf(count), { count, all: count === results.length })] : [];
    })
    .join(" ");
}

export const copyKept = (copy: string | undefined): Inline[] =>
  copy ? [["copy kept as ", v.path(copy)]] : [];
