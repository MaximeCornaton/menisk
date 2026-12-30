/** What is said when the queue cannot keep what it should of a job whose command goes on; `part` names what is lost. */
export const notRecorded = (error: unknown, part: "" | " in its history" = ""): string =>
  `the queue has not recorded this job${part}: ${error instanceof Error ? error.message : error}`;

/** Once the command runs, its own result is what the caller gets, whatever the queue does: a write that fails is said. */
export async function recorded(
  say: (text: string) => void,
  write: () => void | Promise<void>,
): Promise<void> {
  try {
    await write();
  } catch (error) {
    say(notRecorded(error));
  }
}
