/**
 * The one place that reads which system this is, and the one chooser of what each system does in its own way: the
 * modules that choose (`system`, `awake`, `terminal-modes`) ask it. A system that is neither is refused, never taken
 * for one of them.
 */
import { Unsupported } from "./no-answer.ts";

export type SystemName = "linux" | "macos";

const NAMES: ReadonlyMap<string, SystemName> = new Map([
  ["linux", "linux"],
  ["darwin", "macos"],
]);

/** What the system of `platform` is given of `choices`; the others are not loaded. Rejects with `Unsupported`. */
export async function chooseSystem<T>(
  choices: Record<SystemName, () => Promise<T>>,
  platform: string = process.platform,
): Promise<T> {
  const name = NAMES.get(platform);
  if (name) return choices[name]();
  throw new Unsupported(
    `Menisk runs on macOS and Linux, and on Windows inside WSL2: not on ${platform}`,
  );
}
