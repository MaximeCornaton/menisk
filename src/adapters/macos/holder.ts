/** `-i`: idle sleep only, never `-s`, which resists the lid on a charger. `-w` ends it with the pid. */
export const holdAwake = (pid: number): [string, ...string[]] => [
  "caffeinate",
  "-i",
  "-w",
  String(pid),
];

/**
 * Starts a program that holds the machine awake and ends with the process it watches, so a wrapper killed
 * outright leaves nothing behind.
 */
export function startHolder(program: string, ...args: string[]): void {
  try {
    // Unreferenced: this program ends by letting its event loop drain, and the holder ends only after it.
    Bun.spawn([program, ...args], { stdio: ["ignore", "ignore", "ignore"] }).unref();
  } catch {
    // The program is missing or the system refused the process: the run goes on without the hold.
  }
}
