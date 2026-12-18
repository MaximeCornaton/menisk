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

/**
 * The first line of install and uninstall for what they could not do: the same wherever it came from.
 * A folder on the way that is a link is named, and the hook is never asked to go to a file that is not there:
 * `byHand` is told where by hand ("it", or the folder the link leads to).
 */
export function notDone(
  change: Extract<Change<never>, { status: "left" }>,
  file: string,
  byHand: (where: string) => string,
  home: string,
): string {
  if (change.at) {
    const link = tilde(change.at, home);
    return `Left ${link} as it is, because it is a link, so nothing was written through it. ${byHand(`a .json file in the folder ${link} leads to`)}`;
  }
  return `Left ${file} as it is, because ${change.because}. ${byHand("it")}`;
}

export const copyKept = (copy: string | undefined, home: string) =>
  copy ? ` (copy kept as ${tilde(copy, home)})` : "";
