/** `idle` only: the lid and the suspend of the person are not ours. `tail` ends with the pid, and so does the lock. */
export const holdAwake = (pid: number): string[] => [
  "systemd-inhibit",
  "--what=idle",
  "--who=menisk",
  "--why=a job waits or runs",
  "--mode=block",
  "tail",
  `--pid=${pid}`,
  "-f",
  "/dev/null",
];
