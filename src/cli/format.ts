import { sep } from "node:path";
export const gigabytes = (amount: number) => `${amount.toFixed(1)} GB`;

/** 75 s reads 1:15, two hours read 2:00:00. */
export function duration(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const two = (amount: number) => String(amount).padStart(2, "0");
  const end = two(seconds % 60);
  return hours > 0 ? `${hours}:${two(minutes % 60)}:${end}` : `${minutes}:${end}`;
}

/** A path under the home as people write it: ~/.claude/settings.json. */
export const tilde = (path: string, home: string) =>
  path === home || path.startsWith(`${home}/`) || path.startsWith(`${home}${sep}`)
    ? `~${path.slice(home.length)}`
    : path;
