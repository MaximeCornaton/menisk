/** Where a command runs. */
export interface Location {
  /** What all the worktrees of one repository share; undefined outside of a repository. */
  repository: string | undefined;
  /** Inside the repository, or the whole path outside of one. */
  folder: string;
}

/** Names one command in one place, word by word: `tsc "a b"` is not `tsc a b`. */
export function taskOf(command: readonly string[], { repository, folder }: Location): string {
  return JSON.stringify([repository ?? null, folder, ...command]);
}
