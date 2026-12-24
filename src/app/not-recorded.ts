/** What is said when the queue cannot keep what it should of a job whose command goes on; `part` names what is lost. */
export const notRecorded = (error: unknown, part: "" | " in its history" = ""): string =>
  `the queue has not recorded this job${part}: ${error instanceof Error ? error.message : error}`;
