import type { Change } from "../app/change-hook-file.ts";
import type { HookShape } from "../domain/hook-file.ts";
import { tilde } from "./format.ts";

/** What to add to the hooks of an agent by hand, on one line. */
export const hookByHand = ({ event, grouped, tool, entry, top }: HookShape) =>
  JSON.stringify({
    ...top,
    hooks: { [event]: [grouped ? { matcher: tool, hooks: [entry] } : entry] },
  });

/** What to delete by hand. */
export const hookLine = (shape: HookShape) => shape.line;

/** The first line of install and uninstall for what they could not do: the same wherever it came from. */
export function notDone(
  change: Extract<Change<never>, { status: "left" }>,
  file: string,
  byHand: string,
): string {
  return `Left ${file} as it is, because ${change.because}. ${byHand}`;
}

export const copyKept = (copy: string | undefined, home: string) =>
  copy ? ` (copy kept as ${tilde(copy, home)})` : "";
