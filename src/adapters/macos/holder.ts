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
