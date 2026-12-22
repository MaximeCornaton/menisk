/**
 * Starts a program that holds the machine awake and ends with the process it watches, so a wrapper killed
 * outright leaves nothing behind. Nothing starts when the program is not installed or cannot start: in doubt
 * the work goes on, and a machine that sleeps is what it was before.
 */
export function startHolder(argv: readonly string[]): void {
  const [program] = argv;
  if (program === undefined || Bun.which(program) === null) return;
  try {
    // Unreferenced: this program ends by letting its event loop drain, and the holder ends only after it.
    Bun.spawn([...argv], { stdio: ["ignore", "ignore", "ignore"] }).unref();
  } catch {
    // The system refused one more process.
  }
}
