/** What a script refuses to do, and why: said to the person in one line. Any other error is a fault, and keeps its stack. */
export class Refusal extends Error {}

/** Runs a script: a refusal is told, and ends it with a failure. */
export async function refusing(script: () => void | Promise<void>): Promise<void> {
  try {
    await script();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
