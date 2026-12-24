/** What is said when the queue cannot keep what it should of a job whose command goes on. */
export const notRecorded = (error: unknown): string =>
  `the queue has not recorded this job: ${error instanceof Error ? error.message : error}`;
